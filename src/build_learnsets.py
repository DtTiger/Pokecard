"""Build the shared skill catalog from PokéAPI learnsets and evolution data."""
import argparse
from collections import defaultdict
import csv
from functools import cache
import json
from pathlib import Path

from card_versions import VERS

ROOT = Path(__file__).resolve().parent
DATA = ROOT / 'data'
VERSION_GROUPS = {
    'red': (28,), 'green': (28,), 'blue': (1,), 'yellow': (2,),
    'gold': (3,), 'silver': (3,), 'crystal': (4,),
    'ruby': (5,), 'sapphire': (5,), 'emerald': (6,), 'firered': (7,), 'leafgreen': (7,),
    'diamond': (8,), 'pearl': (8,), 'platinum': (9,), 'heartgold': (10,), 'soulsilver': (10,),
    'black': (11,), 'white': (11,), 'black2': (14,), 'white2': (14,),
    'x': (15,), 'y': (15,), 'or': (16,), 'as': (16,), 'sun': (17,), 'moon': (17,), 'us': (18,), 'um': (18,),
    'sword': (20, 21, 22), 'shield': (20, 21, 22), 'bd': (23,), 'sp': (23,), 'pla': (24,),
    'scarlet': (25, 26, 27), 'violet': (25, 26, 27),
}

# These forms use a specific pre-transformation form, whose name is not derivable from the suffix.
FORM_SOURCES = {
    'eternatus-eternamax': ('eternatus',),
    'floette-mega': ('floette-eternal',),
    'greninja-ash': ('greninja-battle-bond',),
    'marowak-totem': ('marowak-alola',),
    'necrozma-ultra': ('necrozma-dusk', 'necrozma-dawn'),
}
GRADES = ('BASE', 'R', 'SR', 'SSR', 'UR', 'DR')
TYPES = dict(zip('normal fire water electric grass ice fighting poison ground flying psychic bug rock ghost dragon dark steel fairy'.split(),
                 '一般 火 水 电 草 冰 格斗 毒 地面 飞行 超能力 虫 岩石 幽灵 龙 恶 钢 妖精'.split()))


def load(name):
    return json.loads((DATA / name).read_text(encoding='utf-8'))


def rows(path):
    with path.open(newline='', encoding='utf-8-sig') as stream:
        yield from csv.DictReader(stream)


def evolution_parents(args, pokemon):
    species_parents = {int(row['id']): int(row['evolves_from_species_id']) for row in rows(args.species)
                       if row['evolves_from_species_id']}
    forms = {row['id']: int(row['pokemon_id']) for row in rows(args.forms)}
    defaults = {int(row['species_id']): int(row['id']) for row in pokemon if row['is_default'] == '1'}
    parents = defaultdict(set)
    defined = set()
    for row in rows(args.evolution):
        species = int(row['evolved_species_id'])
        previous_species = species_parents.get(species)
        if not previous_species:
            continue
        source = forms[row['required_pokemon_form_id']] if row['required_pokemon_form_id'] else defaults[previous_species]
        target = forms[row['evolved_pokemon_form_id']] if row['evolved_pokemon_form_id'] else defaults[species]
        if source != target:
            parents[target].add(source)
        defined.add(species)
    for species, previous in species_parents.items():
        if species not in defined:
            parents[defaults[species]].add(defaults[previous])
    return parents


def add_form_parents(parents, forms, by_slug):
    for form in forms:
        key = form['key']
        sources = FORM_SOURCES.get(key)
        if sources is None:
            for suffix in ('-mega', '-primal', '-gmax', '-totem'):
                if suffix in key and (form['formType'] != 'variant' or suffix == '-totem'):
                    sources = (key.replace(suffix, '').rstrip('-'),)
                    break
        if sources is None and form['formType'] == 'ultra':
            sources = (key,)
        if sources is None:
            continue
        source_ids = [by_slug[slug] for slug in sources if slug in by_slug]
        if not source_ids:
            # X/Y and Z-A designations can follow the transformation suffix in game data.
            stem = key.split('-mega', 1)[0]
            source_ids = [by_slug.get(stem, form['baseId'])]
        parents[form['id']].update(source for source in source_ids if source != form['id'])


def learnable_moves(args, cards, active, legacy):
    pokemon = list(rows(args.pokemon))
    by_slug = {row['identifier']: int(row['id']) for row in pokemon}
    parents = evolution_parents(args, pokemon)
    add_form_parents(parents, [card for card in cards if 'formType' in card], by_slug)
    direct = defaultdict(set)
    seen_groups = defaultdict(set)
    for row in rows(args.moves):
        id_, move = int(row['pokemon_id']), int(row['move_id'])
        if move in active or move in legacy:
            direct[id_].add(move)
            seen_groups[id_].add(int(row['version_group_id']))

    ids_by_name = defaultdict(list)
    for card in cards:
        ids_by_name[card['name']].append(card['id'])
    grouped = {id_: ids[0] for ids in ids_by_name.values() for id_ in ids}
    grouped_moves, grouped_parents = defaultdict(set), defaultdict(set)
    for id_, moves in direct.items():
        grouped_moves[grouped.get(id_, id_)].update(moves)
    for id_, sources in parents.items():
        group = grouped.get(id_, id_)
        grouped_parents[group].update(grouped.get(source, source) for source in sources)
        grouped_parents[group].discard(group)

    @cache
    def inherited(id_):
        return grouped_moves[id_].union(*(inherited(parent) for parent in sorted(grouped_parents[id_])))

    by_id = {card['id']: sorted(inherited(grouped[card['id']])) for card in cards}
    latest_version = {}
    for id_, seen in seen_groups.items():
        for version, *_ in reversed(VERS):
            if seen.intersection(VERSION_GROUPS[version]):
                latest_version[id_] = version
                break
    return by_id, latest_version, ids_by_name


def write_reports(cards, by_id, ids_by_name, active, legacy):
    docs = ROOT.parent / 'docs'
    catalog = {**active, **legacy}
    names_by_move = defaultdict(list)
    with (docs / '宝可梦可装配技能数.csv').open('w', newline='', encoding='utf-8-sig') as stream:
        writer = csv.writer(stream)
        writer.writerow(['全国图鉴编号', '形态ID', '宝可梦', '可选现行技能数', '其中BASE', '其中非BASE', '旧档额外可选', '可同时装配上限'])
        base = {id_ for id_, move in active.items() if move.get('base')}
        for card in sorted(cards, key=lambda card: (card.get('baseId', card['id']), card['id'])):
            id_ = card['id']
            learned = set(by_id[id_])
            writer.writerow([card.get('baseId', id_), id_, card['name'], len(learned & active.keys()),
                             len(learned & base), len(learned & (active.keys() - base)), len(learned & legacy.keys()),
                             int(bool(learned))])
    for name, ids in ids_by_name.items():
        for move in by_id[ids[0]]:
            names_by_move[move].append(name)
    with (docs / '技能可装备宝可梦数.csv').open('w', newline='', encoding='utf-8-sig') as stream:
        writer = csv.writer(stream)
        writer.writerow(['技能ID', '技能名称', '属性', '稀有度', '卡池', '不同宝可梦名称数', '可装备宝可梦'])
        for id_, move in sorted(catalog.items(), key=lambda pair: (pair[0] in legacy, len(names_by_move[pair[0]]), pair[0])):
            names = names_by_move[id_]
            writer.writerow([id_, move['name'], TYPES[move['type']], GRADES[move['tier']],
                             '旧档' if id_ in legacy else '现行', len(names), '、'.join(names)])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key, name in (('moves', 'pokemon_moves.csv'), ('species', 'pokemon_species.csv'), ('pokemon', 'pokemon.csv'),
                      ('forms', 'pokemon_forms.csv'), ('evolution', 'pokemon_evolution.csv')):
        parser.add_argument(key, type=Path, metavar=name)
    args = parser.parse_args()
    cards = list(load('pokedex.json').values()) + load('special_forms.json')
    active = {move['id']: move for move in load('battle_moves.json')}
    legacy = {move['id']: move for move in load('moves_gt80.json') + load('retired_moves.json') if move['id'] not in active}
    by_id, latest_version, ids_by_name = learnable_moves(args, cards, active, legacy)
    (DATA / 'learnsets.json').write_text(json.dumps({'byPokemon': by_id, 'latestVersion': latest_version}, separators=(',', ':')) + '\n', encoding='utf-8')
    write_reports(cards, by_id, ids_by_name, active, legacy)
    print(f'{len(cards)} cards, {len(ids_by_name)} distinct names, {len(active)} active and {len(legacy)} legacy moves')


if __name__ == '__main__':
    main()
