"""Build the ability catalog from reviewed rules and PokéAPI slot histories."""

import argparse
import csv
import json
from collections import defaultdict
from pathlib import Path

from openpyxl import load_workbook

BATTLE_FORMS = {
    'darmanitan-zen': (10017, '达摩狒狒（达摩模式）', ['fire', 'psychic']),
    'darmanitan-galar-zen': (10178, '伽勒尔达摩狒狒（达摩模式）', ['ice', 'fire']),
    'wishiwashi-school': (10127, '弱丁鱼（鱼群）', ['water']),
    'zygarde-complete': (10120, '基格尔德（完全体）', ['dragon', 'ground']),
    'palafin-hero': (10256, '海豚侠（全能形态）', ['water']),
    'terapagos-terastal': (10276, '太乐巴戈斯（太晶形态）', ['normal']),
    'morpeko-hangry': (10187, '莫鲁贝可（空腹花纹）', ['electric', 'dark']),
}

def records(path):
    with path.open(encoding='utf-8-sig', newline='') as source:
        return list(csv.DictReader(source))


def ability_slots(directory):
    current = defaultdict(dict)
    history = defaultdict(list)
    for row in records(directory / 'pokemon_abilities.csv'):
        current[int(row['pokemon_id'])][int(row['slot'])] = int(row['ability_id'])
    for row in records(directory / 'pokemon_abilities_past.csv'):
        history[int(row['pokemon_id'])].append(
            (int(row['generation_id']), int(row['slot']), int(row['ability_id'] or 0))
        )
    return current, history


def create_catalog(workbook_path, api, move_data):
    workbook = load_workbook(workbook_path, read_only=True, data_only=True)
    rules = {}
    for _, identifier, name, slug, _, trigger, effect, _, _, _, review, _ in list(workbook['特性规则'].values)[6:]:
        if review != '暂缓':
            rules[identifier] = {
                'id': identifier, 'key': slug, 'name': name,
                'trigger': trigger.replace('共享血池', '血池'),
                'description': effect.replace('共享血池', '血池'),
            }
    selected = {}
    for _, _, form_id, _, _, _, _, _, specified, _ in list(workbook['宝可梦对应'].values)[6:]:
        if specified:
            selected[form_id] = int(specified)
    current, history = ability_slots(api)
    forms = {}
    for identifier in sorted(current.keys() | history.keys()):
        sequence = []
        for generation in range(3, 10):
            slots = current[identifier].copy()
            for until, slot, ability in sorted(history[identifier], reverse=True):
                if generation <= until:
                    slots[slot] = ability
            eligible = [ability for _, ability in sorted(slots.items()) if ability in rules]
            override = selected.get(identifier)
            sequence.append(override if override in eligible else next(iter(eligible), 0))
        if any(sequence):
            forms[identifier] = sequence[0] if len(set(sequence)) == 1 else sequence
    workbook.close()
    flags = {row['id']: row['identifier'] for row in records(move_data / 'move_flags.csv')}
    tags = defaultdict(list)
    for row in records(move_data / 'move_flag_map.csv'):
        tags[int(row['move_id'])].append(flags[row['move_flag_id']])
    stats = defaultdict(dict)
    for row in records(api / 'pokemon_stats.csv'):
        stats[int(row['pokemon_id'])][int(row['stat_id'])] = int(row['base_stat'])
    battle_forms = {
        key: {'id': identifier, 'name': name, 'types': types, 'key': key,
              'stats': [stats[identifier][i] for i in range(1, 7)]}
        for key, (identifier, name, types) in BATTLE_FORMS.items()
    }
    return {'rules': rules, 'forms': forms, 'moveTags': dict(tags), 'battleForms': battle_forms}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('workbook', type=Path)
    parser.add_argument('api_dir', type=Path)
    parser.add_argument('move_data', type=Path)
    parser.add_argument('--out', type=Path, default=Path(__file__).with_name('data') / 'abilities.json')
    args = parser.parse_args()
    result = create_catalog(args.workbook, args.api_dir, args.move_data)
    args.out.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
