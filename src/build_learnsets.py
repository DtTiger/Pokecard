"""Intersect Pokémon battle-card moves with PokeAPI's versioned pokemon_moves.csv."""
import argparse
from collections import Counter, defaultdict
import csv
import json
from pathlib import Path

from card_versions import DIAMOND_VERSIONS, VERS, assigned_form_version, special_version_overrides

ROOT = Path(__file__).resolve().parent
DATA = ROOT / 'data'
VERSION_GROUPS = {
    'red': (28,), 'green': (28,), 'blue': (1,), 'yellow': (2,),
    'gold': (3,), 'silver': (3,), 'crystal': (4,),
    'ruby': (5,), 'sapphire': (5,), 'emerald': (6,), 'firered': (7,), 'leafgreen': (7,),
    'diamond': (8,), 'pearl': (8,), 'platinum': (9,), 'heartgold': (10,), 'soulsilver': (10,),
    'black': (11,), 'white': (11,), 'black2': (14,), 'white2': (14,),
    'x': (15,), 'y': (15,), 'or': (16,), 'as': (16,), 'sun': (17,), 'moon': (17,), 'us': (18,), 'um': (18,),
    'lgp': (19,), 'lge': (19,), 'sword': (20, 21, 22), 'shield': (20, 21, 22),
    'bd': (23,), 'sp': (23,), 'pla': (24,), 'scarlet': (25, 26, 27), 'violet': (25, 26, 27), 'za': (30, 31),
}


def load(name):
    return json.loads((DATA / name).read_text(encoding='utf-8'))


def read_learnsets(source, ids, versions):
    groups = {version for patch_groups in VERSION_GROUPS.values() for version in patch_groups}
    legal = defaultdict(set)
    observed = set()
    with source.open(newline='', encoding='utf-8-sig') as csv_file:
        for row in csv.DictReader(csv_file):
            pokemon, group, move = map(int, (row['pokemon_id'], row['version_group_id'], row['move_id']))
            if pokemon not in ids or group not in groups:
                continue
            observed.add((pokemon, group))
            if move in versions:
                legal[pokemon, group].add(move)
    return legal, observed


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('csv', type=Path, help='PokeAPI pokemon_moves.csv')
    args = parser.parse_args()
    species = list(load('pokedex.json').values())
    forms = load('special_forms.json')
    rosters = {region: set(ids) for region,ids in load('rosters.json').items()}
    overrides = special_version_overrides(load('stat_history.json'))
    catalog = load('battle_moves.json')
    ids = {mon['id'] for mon in species + forms}
    base = {move['id'] for move in catalog if move.get('base')}
    active = {move['id'] for move in catalog} - base
    legacy = {move['id'] for move in load('moves_gt80.json')} - active - base
    legal, observed = read_learnsets(args.csv, ids, active | base | legacy)
    patches = sorted(set(VERSION_GROUPS.values()))
    group_index = {patch: i for i, patch in enumerate(patches)}
    group_maps = []
    for patch in patches:
        by_mon = {}
        for mon in species + forms:
            mon_id = mon['id']
            available = set().union(*(legal[mon_id, group] for group in patch))
            covered = any((mon_id,group) in observed for group in patch)
            if mon.get('formType') in {'mega', 'gmax', 'ultra'} and not covered:
                base_id = mon['baseId']
                covered = any((base_id,group) in observed for group in patch)
                available = set().union(*(legal[base_id, group] for group in patch))
            if covered:
                by_mon[mon_id] = sorted(available)
        group_maps.append(by_mon)
    versions = {name: group_index[patch] for name, patch in VERSION_GROUPS.items()}
    result = {'versions': versions, 'groups': group_maps}
    (DATA / 'learnsets.json').write_text(json.dumps(result, separators=(',', ':')) + '\n', encoding='utf-8')

    output = ROOT.parent / 'docs' / '宝可梦可装配技能数.csv'
    catalog_ids = active | base
    maximums = Counter()
    uncovered = 0
    with output.open('w', newline='', encoding='utf-8-sig') as csv_file:
        writer = csv.writer(csv_file)
        writer.writerow(['全国图鉴编号', '形态ID', '宝可梦', '可选招式数（游戏卡版本去重）', '其中BASE（自动解锁）',
                         '其中非BASE', '旧档额外可选', '游戏卡单版本可选最少', '游戏卡单版本可选最多',
                         '可同时装配上限', '游戏卡适用版本', *versions])
        for mon in sorted(species + forms, key=lambda mon: (mon.get('baseId', mon['id']), mon['id'])):
            mon_id = mon['id']
            if 'formType' in mon:
                relevant = overrides[mon_id][1] if mon_id in overrides else mon.get('versions')
                relevant = relevant or DIAMOND_VERSIONS.get(mon['formType'],('red',))
                card_versions = [assigned_form_version(mon,relevant)]
            else:
                relevant = versions
                card_versions = [ver[0] for ver in VERS if mon_id in rosters.get(ver[4],())]
            counts, all_moves = [], set()
            known = []
            for version in versions:
                learned = group_maps[versions[version]].get(mon_id) if version in relevant else None
                count = len(catalog_ids.intersection(learned)) if learned is not None else None
                if version in card_versions and learned is not None:
                    all_moves.update(learned)
                    known.append(count)
                counts.append(count)
            if known:
                maximums[max(known)] += 1
            else:
                uncovered += 1
            totals = [len(pool & all_moves) if known else None for pool in (catalog_ids,base,active,legacy)]
            writer.writerow([mon.get('baseId', mon_id), mon_id, mon['name'], *totals,
                             min(known) if known else None, max(known) if known else None,
                             int(any(known)) if known else None, '、'.join(card_versions), *counts])
    buckets = ((0,0), (1,5), (6,10), (11,20), (21,40), (41,60), (61,len(catalog_ids)))
    print(f'{len(species)} species, {len(forms)} forms; without a game card version with a learnset: {uncovered}')
    for start, end in buckets:
        count = sum(n for size,n in maximums.items() if start <= size <= end)
        print(f'{start}–{end}: {count}')


if __name__ == '__main__':
    main()
