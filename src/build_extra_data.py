"""构建特殊形态、技能卡、携带道具及其素材和 Excel 导出。"""

import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
import json
from pathlib import Path
import shutil
import subprocess
from tempfile import NamedTemporaryFile
from time import sleep
from unicodedata import east_asian_width
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from xml.etree import ElementTree as ET
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

from fetch_art import CDN, SHA, UA


ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "src" / "data"
ART = ROOT / "art"
CACHE = ROOT / ".cache"
RAW = CACHE / "raw"
POKEMON = ROOT.with_name("Pokemon")
API = "https://pokeapi.co/api/v2"
FORMS_CACHE = CACHE / "pokeapi_forms.json"
SPRITES_RAW = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/"
SPRITES_LATEST = "https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/"
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
STAT_KEYS = ("hp", "attack", "defense", "special-attack", "special-defense", "speed")
ULTRA_BEAST_IDS = (793, 794, 795, 796, 797, 798, 799, 803, 804, 805, 806)
RARITIES = {1: "R", 2: "SR", 3: "SSR", 4: "UR"}
GMAX_SUFFIX = {
    "urshifu-single-strike-gmax": "(一击)",
    "urshifu-rapid-strike-gmax": "(连击)",
    "toxtricity-amped-gmax": "(高调)",
    "toxtricity-low-key-gmax": "(低调)",
}
MEGA_SUFFIX = {
    "meowstic-male-mega": "(雄性)",
    "meowstic-female-mega": "(雌性)",
    "magearna-mega": "(通常)",
    "magearna-original-mega": "(500年前的样子)",
    "tatsugiri-curly-mega": "(上弓姿势)",
    "tatsugiri-droopy-mega": "(下垂姿势)",
    "tatsugiri-stretchy-mega": "(平挺姿势)",
}
VARIANT_NAMES = {
    "pikachu-starter": ("搭档皮卡丘", ("lgp",)),
    "eevee-starter": ("搭档伊布", ("lge",)),
    "pikachu-rock-star": ("摇滚皮卡丘", ("or", "as")),
    "pikachu-belle": ("贵妇皮卡丘", ("or", "as")),
    "pikachu-pop-star": ("偶像皮卡丘", ("or", "as")),
    "pikachu-phd": ("博士皮卡丘", ("or", "as")),
    "pikachu-libre": ("摔角手皮卡丘", ("or", "as")),
    "pikachu-original-cap": ("皮卡丘（初始帽子）", ("sun", "moon")),
    "pikachu-hoenn-cap": ("皮卡丘（丰缘帽子）", ("sun", "moon")),
    "pikachu-sinnoh-cap": ("皮卡丘（神奥帽子）", ("sun", "moon")),
    "pikachu-unova-cap": ("皮卡丘（合众帽子）", ("sun", "moon")),
    "pikachu-kalos-cap": ("皮卡丘（卡洛斯帽子）", ("sun", "moon")),
    "pikachu-alola-cap": ("皮卡丘（阿罗拉帽子）", ("sun", "moon")),
    "pikachu-partner-cap": ("皮卡丘（就决定是你了之帽）", ("us", "um")),
    "pikachu-world-cap": ("皮卡丘（世界帽子）", ("sword", "shield")),
    "floette-eternal": ("永恒之花花叶蒂", ("za",)),
    "greninja-battle-bond": ("牵绊变身甲贺忍蛙", ("sun", "moon")),
    "greninja-ash": ("小智版甲贺忍蛙", ("sun", "moon")),
    "rockruff-own-tempo": ("我行我素岩狗狗", ("us", "um")),
    "ursaluna-bloodmoon": ("赫月月月熊", ("scarlet", "violet")),
    "magearna-original": ("原本颜色玛机雅娜", ("sword", "shield")),
    "zarude-dada": ("阿爸萨戮德", ("sword", "shield")),
}
TOTEM_KEYS = (
    "raticate-totem-alola", "gumshoos-totem", "vikavolt-totem", "ribombee-totem",
    "araquanid-totem", "lurantis-totem", "salazzle-totem", "marowak-totem",
    "togedemaru-totem", "mimikyu-totem-disguised", "mimikyu-totem-busted", "kommo-o-totem",
)
TOTEM_SUFFIX = {
    "raticate-totem-alola": "（阿罗拉）",
    "marowak-totem": "（阿罗拉）",
    "mimikyu-totem-disguised": "（化形布）",
    "mimikyu-totem-busted": "（现形布）",
}
REGIONAL_EDITIONS = {
    'alola': ('阿罗拉', ('sun', 'moon', 'us', 'um'), 7),
    'galar': ('伽勒尔', ('sword', 'shield'), 8),
    'hisui': ('洗翠', ('pla',), 8),
    'paldea': ('帕底亚', ('scarlet', 'violet'), 9),
}
TAUROS_BREEDS = {'combat': '斗战种', 'blaze': '火炽种', 'aqua': '水澜种'}


def regional_form(key):
    if key == 'darmanitan-galar-standard':
        return 'galar'
    if key.startswith('tauros-paldea-'):
        return 'paldea'
    region = key.rsplit('-', 1)[-1]
    return region if region in REGIONAL_EDITIONS and key not in TOTEM_KEYS else None


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def write_bytes(path, data):
    if path.is_file() and path.read_bytes() == data:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, delete=False) as temp:
        temp_path = Path(temp.name)
        try:
            temp.write(data)
            temp.close()
            temp_path.replace(path)
        finally:
            temp_path.unlink(missing_ok=True)


def write_json(path, value):
    write_bytes(path, (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))


def fetch(url, timeout):
    with urlopen(Request(url, headers=UA), timeout=timeout) as response:
        return response.read()


def api_json(url):
    for attempt in range(3):
        try:
            return json.loads(fetch(url, timeout=25))
        except (OSError, ValueError) as exc:
            if attempt == 2 or isinstance(exc, HTTPError) and exc.code in (400, 404):
                raise RuntimeError(f"PokeAPI 请求失败 {url} ({exc})") from exc
            sleep(attempt + 1)


def api_id(url):
    return int(url.rstrip("/").rsplit("/", 1)[-1])


def form_type(key):
    if "-mega" in key or "-primal" in key:
        return "mega"
    if "-gmax" in key or key == "eternatus-eternamax":
        return "gmax"
    if key == "necrozma-ultra":
        return "ultra"
    if key in VARIANT_NAMES or key in TOTEM_KEYS:
        return "variant"
    if regional_form(key):
        return "regional"
    return ""


def fetch_form_index():
    url = f"{API}/pokemon?limit=1500"
    forms = {}
    while url:
        page = api_json(url)
        for entry in page["results"]:
            id_ = api_id(entry["url"])
            if id_ >= 10000 and form_type(entry["name"]):
                forms[str(id_)] = entry
        url = page["next"]
    if forms.get("10157", {}).get("name") != "necrozma-ultra":
        raise ValueError("PokeAPI 清单缺少 10157 necrozma-ultra")
    missing = (VARIANT_NAMES.keys() | set(TOTEM_KEYS)) - {entry["name"] for entry in forms.values()}
    if missing:
        raise ValueError(f"PokeAPI 清单缺少形态 {sorted(missing)}")
    return forms


def fetch_form_detail(entry):
    data = api_json(entry["url"])
    if data["name"] != entry["name"] or data["id"] != api_id(entry["url"]):
        raise ValueError(f"PokeAPI 清单和详情不一致 {entry['url']}")
    stats = {value["stat"]["name"]: value["base_stat"] for value in data["stats"]}
    return {
        "key": data["name"],
        "baseId": api_id(data["species"]["url"]),
        "types": [slot["type"]["name"] for slot in sorted(data["types"], key=lambda x: x["slot"])],
        "stats": [stats[key] for key in STAT_KEYS],
    }


def form_name(key, base_name, kind):
    if kind == 'regional':
        region = regional_form(key)
        breed = TAUROS_BREEDS.get(key.split('-')[-2]) if key.startswith('tauros-paldea-') else None
        return f'{base_name}（{REGIONAL_EDITIONS[region][0]}{"·" + breed if breed else ""}）'
    if kind == "variant":
        if key in VARIANT_NAMES:
            return VARIANT_NAMES[key][0]
        return "霸主" + base_name + TOTEM_SUFFIX.get(key, "")
    if key == "eternatus-eternamax":
        return "无极巨化无极汰那"
    if key == "necrozma-ultra":
        return "究极奈克洛兹玛"
    if kind == "gmax":
        return "超极巨" + base_name + GMAX_SUFFIX.get(key, "")
    if "-primal" in key:
        return "原始" + base_name
    suffix = MEGA_SUFFIX.get(key, "")
    if key.endswith(("-mega-x", "-mega-y", "-mega-z")):
        suffix = key[-1].upper()
    return "超级" + base_name + suffix


def build_special_forms(pokedex, workers, refresh):
    cache = read_json(FORMS_CACHE) if FORMS_CACHE.is_file() else {}
    cached_index = cache.get("index", {})
    required = VARIANT_NAMES.keys() | set(TOTEM_KEYS)
    cached_names = {entry["name"] for entry in cached_index.values()}
    has_regional_forms = all(any(regional_form(key) == region for key in cached_names) for region in REGIONAL_EDITIONS)
    index = fetch_form_index() if refresh or not required <= cached_names or not has_regional_forms else cached_index
    previous = cache.get("details", {})
    details = {
        id_: previous[id_]
        for id_, entry in index.items()
        if not refresh and id_ in previous and previous[id_]["key"] == entry["name"]
    }
    pending = {id_: entry for id_, entry in index.items() if id_ not in details}
    print(f"PokeAPI 清单 {len(index)} 条，详情缓存命中 {len(details)} 条，待请求 {len(pending)} 条")
    if pending:
        errors = []
        with ThreadPoolExecutor(max_workers=workers) as pool:
            requests = {pool.submit(fetch_form_detail, entry): id_ for id_, entry in pending.items()}
            for future in as_completed(requests):
                try:
                    details[requests[future]] = future.result()
                except (RuntimeError, ValueError, KeyError) as exc:
                    errors.append(f"{requests[future]}: {exc}")
        write_json(FORMS_CACHE, {"index": index, "details": dict(sorted(details.items(), key=lambda x: int(x[0])))})
        if errors:
            raise RuntimeError("以下特殊形态详情获取失败，成功详情已缓存\n" + "\n".join(errors))

    forms = []
    for id_, detail in details.items():
        base_id, key, stats = detail["baseId"], detail["key"], detail["stats"]
        base = pokedex[str(base_id)]
        kind = form_type(key)
        forms.append({
            "id": int(id_), "baseId": base_id, "key": key,
            "name": form_name(key, base["name"], kind), "formType": kind,
            "types": detail["types"], "stats": stats, "bst": sum(stats),
            "gen": base["generation"],
        })
        if kind == "variant":
            forms[-1]["versions"] = VARIANT_NAMES[key][1] if key in VARIANT_NAMES else ("us", "um")
        if kind == 'regional':
            region = regional_form(key)
            _, versions, generation = REGIONAL_EDITIONS[region]
            forms[-1].update(region=region, versions=versions, gen=generation)
    for id_ in ULTRA_BEAST_IDS:
        base = pokedex[str(id_)]
        forms.append({
            "id": 20000 + id_, "baseId": id_, "key": base["key"], "name": "究极·" + base["name"],
            "formType": "ultra", "types": base["types"],
            "stats": [base["stats"][key] for key in STAT_KEYS], "bst": base["bst"], "gen": 7,
        })
    for field in ("id", "key", "name"):
        duplicates = [value for value, count in Counter(form[field] for form in forms).items() if count > 1]
        if duplicates:
            raise ValueError(f"特殊形态 {field} 重复 {duplicates}")
    for form in forms:
        if not form["types"] or len(form["stats"]) != 6 or sum(form["stats"]) != form["bst"]:
            raise ValueError(f"特殊形态属性或种族值异常 {form['key']}")
    return sorted(forms, key=lambda form: form["id"])


def build_moves(source):
    cards = []
    for move in sorted(source.values(), key=lambda move: move["id"]):
        power = move["power"]
        if power is None or power <= 80:
            continue
        if move["damageClass"] not in ("physical", "special"):
            raise ValueError(f"技能 {move['key']} 的伤害分类异常")
        id_ = move["id"]
        cards.append({
            "id": id_, "cardId": 30000 + id_,
            **{key: move[key] for key in ("key", "name", "type", "damageClass", "power", "pp", "priority", "recoil")},
            "tier": 1 + sum(power > threshold for threshold in (95, 110, 125)),
            "gen": 1 + sum(id_ > threshold for threshold in (165, 251, 354, 467, 559, 621, 742, 850)),
        })
    return cards


# 初始卡牌配置。倍率使用小数，生命回复比例以备注中的基数为准。
# 列顺序为 key、稀有度、原版效果、效果代码、数值、触发时机、修改备注。
CORE_ITEMS = (
    ("leftovers", 4, "每回合结束时按持有者血量的8%回复己方血池。", "healHolderHpFraction", 0.08, "turnEnd", "按持有者血量计算。"),
    ("life-orb", 4, "攻击招式伤害提高30%，造成伤害后损失最大HP的1/10。", "lifeOrb", 1.3, "damageDealt", "数值为伤害倍率，命中后另扣最大HP的10%。"),
    ("choice-band", 4, "攻击提高50%，只能使用上场后首次选定的招式，换下后解除。", "choiceAttackMultiplier", 1.5, "moveSelect", "选定招式锁定持续到换下。"),
    ("choice-specs", 4, "特攻提高50%，只能使用上场后首次选定的招式，换下后解除。", "choiceSpAttackMultiplier", 1.5, "moveSelect", "选定招式锁定持续到换下。"),
    ("choice-scarf", 4, "速度提高50%，只能使用上场后首次选定的招式，换下后解除。", "choiceSpeedMultiplier", 1.5, "moveSelect", "选定招式锁定持续到换下。"),
    ("focus-sash", 4, "满HP时受到足以倒下的一击，消耗道具并保留1点HP。", "surviveAtFullHp", 1, "lethalHit", "数值为保留的HP。"),
    ("assault-vest", 3, "特防提高50%，但无法选择变化招式。", "assaultVest", 1.5, "moveSelect", "数值为特防倍率。"),
    ("eviolite", 3, "仍可进化的携带者防御和特防提高50%。", "eviolite", 1.5, "statCalculation", "按物种是否仍可进化判定。"),
    ("expert-belt", 3, "效果绝佳的招式伤害提高20%。", "superEffectiveDamageMultiplier", 1.2, "damageDealt", ""),
    ("rocky-helmet", 3, "受到接触招式攻击时，令攻击者损失其最大HP的1/6。", "contactDamageFraction", 0.1666666667, "contactHit", "按攻击者最大HP计算，原版比例为1/6。"),
    ("weakness-policy", 3, "被效果绝佳的攻击命中时，消耗道具，攻击和特攻各提高2级。", "weaknessPolicy", 2, "superEffectiveHit", "数值表示两项能力各自提高的级数。"),
    ("quick-claw", 2, "有20%概率在相同招式优先度内先行动。", "actFirstChance", 0.2, "turnOrder", "按同优先度组判定。"),
    ("shell-bell", 2, "造成伤害后，回复相当于实际伤害1/8的HP。", "healDamageFraction", 0.125, "damageDealt", "按实际伤害计算。"),
    ("sitrus-berry", 2, "HP降至一半或更少时消耗，回复最大HP的1/4。", "healAtHalfHp", 0.25, "hpChanged", "一次性，按最大HP计算。"),
    ("scope-lens", 2, "击中要害率提高1级。", "criticalStage", 1, "criticalRoll", ""),
    ("razor-claw", 2, "击中要害率提高1级，也可触发特定进化。", "criticalStage", 1, "criticalRoll", "卡牌仅记录对战效果。"),
    ("muscle-band", 2, "物理招式的伤害提高10%。", "physicalDamageMultiplier", 1.1, "damageDealt", ""),
    ("wise-glasses", 2, "特殊招式的伤害提高10%。", "specialDamageMultiplier", 1.1, "damageDealt", ""),
    ("metronome", 2, "连续使用同一招式时，每多用一次伤害倍率增加0.2，最高2倍。", "repeatMoveDamageStep", 0.2, "damageDealt", "更换招式后重置，最高2倍。"),
    ("black-sludge", 2, "每回合结束时，毒属性携带者回复最大HP的1/16，其他属性携带者损失最大HP的1/8。", "blackSludge", 0.0625, "turnEnd", "数值为毒属性回复比例，其他属性扣最大HP的1/8。"),
    ("air-balloon", 3, "持有期间免疫常规地面招式。被攻击招式命中后气球破裂。", "groundImmunityUntilHit", 1, "damageTaken", "数值1表示启用。"),
    ("focus-band", 2, "受到足以倒下的一击时，有10%概率保留1点HP。", "surviveLethalHitChance", 0.1, "lethalHit", "触发后保留1点HP，道具可再次触发。"),
    ("heavy-duty-boots", 3, "上场时免受对方场地上入场陷阱的影响。", "entryHazardImmunity", 1, "switchIn", "数值1表示启用。"),
    ("safety-goggles", 2, "免疫沙暴等天气造成的伤害，并免疫粉尘类招式和孢子特性。", "powderAndWeatherImmunity", 1, "effectCheck", "数值1表示启用。"),
    ("clear-amulet", 3, "防止携带者的能力被对手招式或特性降低。", "opponentStatDropImmunity", 1, "statDrop", "数值1表示启用。"),
    ("loaded-dice", 3, "提高连续招式打出较高段数的概率，通常使2至5段的招式命中4至5段。", "multiHitMinimum", 4, "multiHitRoll", "配置适用于常规2至5段招式。"),
    ("booster-energy", 4, "消耗道具以触发古代活性或夸克充能，强化除HP外最高的能力。", "paradoxAbilityBoost", 1.3, "abilityActivation", "一般能力倍率1.3，最高项为速度时倍率1.5。"),
    ("light-clay", 2, "让携带者使出的反射壁、光墙和极光幕持续8回合。", "screenDuration", 8, "screenSet", "数值为总回合数。"),
    ("kings-rock", 2, "符合条件的攻击有10%概率使目标畏缩。也可触发特定进化。", "flinchChance", 0.1, "damageDealt", "不叠加招式自带的畏缩概率。"),
    ("razor-fang", 2, "符合条件的攻击有10%概率使目标畏缩。也可触发特定进化。", "flinchChance", 0.1, "damageDealt", "不叠加招式自带的畏缩概率。"),
    ("white-herb", 2, "能力低于初始等级时消耗，将所有低于初始等级的能力恢复至0级。", "clearNegativeStages", 1, "statDrop", "一次性，数值1表示启用。"),
    ("lagging-tail", 1, "在同一优先度内，携带者最后行动。", "actLast", 1, "turnOrder", "数值1表示启用。"),
    ("iron-ball", 1, "速度减半，并令携带者落地，通常因此能受到地面招式攻击。", "ironBall", 0.5, "turnOrder", "数值为速度倍率，另附带落地效果。"),
    ("sticky-barb", 1, "每回合损失最大HP的1/8。受到接触攻击时可转移给未携带道具的攻击者。", "stickyBarb", 0.125, "turnEnd", "数值为扣血比例，接触转移由同一代码另行处理。"),
    ("big-root", 2, "吸取招式及部分持续吸取效果的HP回复量提高30%。", "drainHealMultiplier", 1.3, "drainHeal", ""),
    ("bright-powder", 2, "使有概率暴击的攻击暴击率降低10个百分点。", "incomingCritReduction", 0.1, "criticalRoll", ""),
)

TYPE_ITEMS = (
    ("normal", "一般", "silk-scarf", "chilan-berry"),
    ("fire", "火", "charcoal", "occa-berry"),
    ("water", "水", "mystic-water", "passho-berry"),
    ("electric", "电", "magnet", "wacan-berry"),
    ("grass", "草", "miracle-seed", "rindo-berry"),
    ("ice", "冰", "never-melt-ice", "yache-berry"),
    ("fighting", "格斗", "black-belt", "chople-berry"),
    ("poison", "毒", "poison-barb", "kebia-berry"),
    ("ground", "地面", "soft-sand", "shuca-berry"),
    ("flying", "飞行", "sharp-beak", "coba-berry"),
    ("psychic", "超能力", "twisted-spoon", "payapa-berry"),
    ("bug", "虫", "silver-powder", "tanga-berry"),
    ("rock", "岩石", "hard-stone", "charti-berry"),
    ("ghost", "幽灵", "spell-tag", "kasib-berry"),
    ("dragon", "龙", "dragon-fang", "haban-berry"),
    ("dark", "恶", "black-glasses", "colbur-berry"),
    ("steel", "钢", "metal-coat", "babiri-berry"),
    ("fairy", "妖精", "fairy-feather", "roseli-berry"),
)
ITEM_NAME_OVERRIDES = {"roseli-berry": "洛玫果"}
TYPE_NAMES = {key: name for key, name, _, _ in TYPE_ITEMS}


def build_held_items(source):
    rows = [
        (key, "通用", tier, original, effect, value, "", trigger, notes)
        for key, tier, original, effect, value, trigger, notes in CORE_ITEMS
    ]
    for type_, name, key, _ in TYPE_ITEMS:
        notes = "卡牌仅记录对战效果。" if key == "metal-coat" else ""
        rows.append((key, "属性强化", 1, f"{name}属性招式伤害提高20%。",
                     "typeDamageMultiplier", 1.2, type_, "damageDealt", notes))
    for type_, name, _, key in TYPE_ITEMS:
        normal = type_ == "normal"
        condition = "" if normal else "且效果绝佳的"
        trigger = "damageTaken" if normal else "superEffectiveHit"
        rows.append((key, "属性抗性果", 2, f"受到{name}属性{condition}攻击时消耗，伤害减半。",
                     "typeResistMultiplier", 0.5, type_, trigger, "一次性。"))
    if len(rows) != 72 or len({row[0] for row in rows}) != 72:
        raise ValueError("道具清单必须包含 72 个不同的 key")

    items = []
    for id_, (key, category, tier, original, effect, value, filter_, trigger, notes) in enumerate(rows, 1):
        name = ITEM_NAME_OVERRIDES.get(key, source[key]["name"])
        if name == key:
            raise ValueError(f"道具缺少中文名 {key}")
        items.append({
            "id": id_, "cardId": 40000 + id_, "key": key, "name": name, "category": category,
            "tier": tier, "originalEffect": original, "effectType": effect, "effectValue": value,
            "effectTypeFilter": filter_, "trigger": trigger, "notes": notes,
        })
    return items


def sprite_urls(relative):
    path = relative.removeprefix("pokemon/")
    mirrors = [mirror.format(sha=SHA, path=path) for mirror in CDN]
    if relative.startswith("items/"):
        mirrors = [url.replace("/sprites/pokemon/", "/sprites/") for url in mirrors]
    # 固定提交优先，master 提供固定提交之后新增的素材。
    return [mirrors[0], SPRITES_LATEST + relative, SPRITES_RAW + relative, *mirrors[1:]]


def has_png(path):
    if not path.is_file():
        return False
    with path.open("rb") as file:
        return file.read(8) == PNG_MAGIC


def has_webp(path):
    if not path.is_file():
        return False
    with path.open("rb") as file:
        header = file.read(20)
    return (header[:4] == b"RIFF" and header[8:12] == b"WEBP" and len(header) == 20
            and int.from_bytes(header[4:8], "little") + 8 == path.stat().st_size)


def download_png(paths, dest):
    if has_png(dest):
        return dest
    for relative in paths:
        for url in sprite_urls(relative):
            try:
                body = fetch(url, timeout=10)
            except (URLError, TimeoutError, ConnectionError):
                continue
            if body.startswith(PNG_MAGIC) and body.endswith(b"IEND\xaeB\x60\x82"):
                write_bytes(dest, body)
                return dest
    return None


SHARP_SCRIPT = r"""
const fs = require("node:fs");
const { randomUUID } = require("node:crypto");
const sharp = require(process.argv[1]);

async function main() {
    const tasks = JSON.parse(fs.readFileSync(0, "utf8"));
    const failed = [];
    const workers = Array.from({ length: Math.min(6, tasks.length) }, async () => {
        while (tasks.length) {
            const {source, target, special} = tasks.pop();
            const temp = target + "." + randomUUID() + ".tmp";
            try {
                let sprite = sharp(source);
                if (special) {
                    sprite = sprite.trim({background: "#00000000", threshold: 1})
                        .resize(224, 224, {fit: "inside", withoutEnlargement: true});
                }
                await sprite.webp({quality: 86}).toFile(temp);
                await fs.promises.rename(temp, target);
            } catch (error) {
                await fs.promises.rm(temp, {force: true});
                failed.push([target, error.message]);
            }
        }
    });
    await Promise.all(workers);
    process.stdout.write(JSON.stringify(failed));
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
"""


def build_art(forms, items, workers):
    def special_source(id_):
        return download_png(
            [f"pokemon/other/home/{id_}.png", f"pokemon/other/official-artwork/{id_}.png", f"pokemon/{id_}.png"],
            RAW / "special" / f"{id_}.png",
        )

    def item_source(key):
        filename = f"{key}.png"
        local = POKEMON / "assets" / "items" / filename
        return local if has_png(local) else download_png([f"items/{filename}"], RAW / "items" / filename)

    special_targets = {form["id"]: ART / "special" / f"{form['id']}.webp" for form in forms}
    item_targets = {item["key"]: ART / "items" / f"{item['key']}.webp" for item in items}
    (ART / "special").mkdir(parents=True, exist_ok=True)
    (ART / "items").mkdir(parents=True, exist_ok=True)

    conversions = []
    with ThreadPoolExecutor(max_workers=workers) as pool:
        pending = {}
        for id_, target in special_targets.items():
            if id_ < 20000 and not has_webp(target):
                pending[pool.submit(special_source, id_)] = (target, True)
        for key, target in item_targets.items():
            if not has_webp(target):
                pending[pool.submit(item_source, key)] = (target, False)
        print(f"待准备或转换的素材 {len(pending)} 张，另有 11 张究极异兽使用基础图")
        for future in as_completed(pending):
            target, special = pending[future]
            source = future.result()
            if source:
                conversions.append({"source": str(source), "target": str(target), "special": special})

    if conversions:
        sharp = POKEMON / "node_modules" / "sharp"
        node = shutil.which("node")
        if not node or not sharp.is_dir():
            raise RuntimeError(f"转换素材需要 Node.js 和 {sharp}")
        print(f"Sharp 正在转换 {len(conversions)} 张 PNG")
        # 保持参数中的路径独立，转换清单通过标准输入传入。
        result = subprocess.run([node, "-e", SHARP_SCRIPT, str(sharp)],
                                input=json.dumps(conversions), capture_output=True, text=True, encoding="utf-8")
        if result.returncode:
            raise RuntimeError(f"Sharp 转换进程失败\n{result.stderr}")
        for target, error in json.loads(result.stdout):
            print(f"警告：Sharp 单张转换失败 {target} ({error})")

    fallbacks = []
    missing_forms = []
    for form in forms:
        id_, base_id = form["id"], form["baseId"]
        target = special_targets[id_]
        base_files = [ART / variant / f"{base_id}.webp" for variant in ("home", "default")]
        base = next((path for path in base_files if has_webp(path)), None)
        if base and (id_ >= 20000 or not has_webp(target)):
            write_bytes(target, base.read_bytes())
        if not has_webp(target):
            missing_forms.append(form["key"])
        elif id_ < 20000:
            if any(has_webp(path) and target.read_bytes() == path.read_bytes() for path in base_files):
                fallbacks.append(form["key"])

    missing_icons = [key for key, path in item_targets.items() if not has_webp(path)]
    for key in missing_icons:
        print(f"警告：未找到可用道具图标 {key}")
    if fallbacks:
        print("使用基础形态图的特殊形态 " + ", ".join(fallbacks))
    return missing_forms, missing_icons, fallbacks


SHEET_ITEMS = "道具卡效果表"
SHEET_MOVES = "技能卡一览(威力超80)"
ITEM_HEADERS = (
    "道具ID", "卡ID", "道具名称", "英文Key", "分类", "稀有度(R/SR/SSR/UR)", "原版效果说明",
    "当前战斗效果代码(effectType)", "效果数值(effectValue)", "限定属性", "触发时机", "自定义修改备注",
)
MOVE_HEADERS = ("技能ID", "卡ID", "技能名称", "英文Key", "属性", "分类(物理/特殊)", "威力",
                "PP", "先制", "反伤", "稀有度")
ITEM_WIDTHS = (10, 10, 15, 23, 14, 18, 46, 35, 18, 12, 22, 41)
MOVE_WIDTHS = (10, 10, 21, 31, 12, 19, 10, 8, 9, 9, 12)
SML = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
DOC_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
PKG_REL = "http://schemas.openxmlformats.org/package/2006/relationships"
CONTENT = "http://schemas.openxmlformats.org/package/2006/content-types"
SML_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml"

STYLES = f"""<?xml version="1.0" encoding="UTF-8"?>
<styleSheet xmlns="{SML}">
  <fonts count="2">
    <font><sz val="10"/><color rgb="FF202B36"/><name val="Microsoft YaHei"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Microsoft YaHei"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF233B50"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="3">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1">
      <alignment vertical="center" wrapText="1"/>
    </xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1">
      <alignment vertical="center" wrapText="1"/>
    </xf>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>
""".encode("utf-8")


def xml_bytes(root):
    return ET.tostring(root, encoding="utf-8", xml_declaration=True)


def wrapped_lines(value, width):
    if not isinstance(value, str):
        return 1
    # CJK 字符通常约占两个数字字符宽，留出额外的单元格边距。
    usable = width - 4
    lines = 1
    column = 0
    for char in value:
        step = 2 if east_asian_width(char) in ("F", "W") else 1
        if column + step > usable:
            lines += 1
            column = 0
        column += step
    return lines


def worksheet_xml(headers, widths, rows):
    root = ET.Element("worksheet", xmlns=SML)
    columns = [chr(ord("A") + i) for i in range(len(headers))]
    bounds = f"A1:{columns[-1]}{len(rows) + 1}"
    ET.SubElement(root, "dimension", ref=bounds)
    views = ET.SubElement(root, "sheetViews")
    view = ET.SubElement(views, "sheetView", workbookViewId="0")
    ET.SubElement(view, "pane", ySplit="1", topLeftCell="A2", activePane="bottomLeft", state="frozen")
    ET.SubElement(view, "selection", pane="bottomLeft", activeCell="A2", sqref="A2")
    ET.SubElement(root, "sheetFormatPr", defaultRowHeight="16")
    cols = ET.SubElement(root, "cols")
    for index, width in enumerate(widths, 1):
        ET.SubElement(cols, "col", min=str(index), max=str(index), width=str(width), customWidth="1")
    data = ET.SubElement(root, "sheetData")
    for index, values in enumerate([headers, *rows], 1):
        line_count = max(wrapped_lines(value, width) for value, width in zip(values, widths, strict=True))
        height = max(32 if index == 1 else 16, 15 * line_count + 4)
        row = ET.SubElement(data, "row", r=str(index), ht=str(height), customHeight="1")
        for col, value in zip(columns, values, strict=True):
            cell = ET.SubElement(row, "c", r=f"{col}{index}", s="1" if index == 1 else "2")
            if isinstance(value, str):
                cell.set("t", "inlineStr")
                string = ET.SubElement(ET.SubElement(cell, "is"), "t")
                if value != value.strip():
                    string.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
                string.text = value
            else:
                ET.SubElement(cell, "v").text = str(value)
    ET.SubElement(root, "autoFilter", ref=bounds)
    return xml_bytes(root)


def workbook_parts(items, moves):
    item_rows = [
        (x["id"], x["cardId"], x["name"], x["key"], x["category"], RARITIES[x["tier"]], x["originalEffect"],
         x["effectType"], x["effectValue"], TYPE_NAMES.get(x["effectTypeFilter"], ""), x["trigger"], x["notes"])
        for x in items
    ]
    move_rows = [
        (x["id"], x["cardId"], x["name"], x["key"], TYPE_NAMES[x["type"]],
         {"physical": "物理", "special": "特殊"}[x["damageClass"]], x["power"], x["pp"],
         x["priority"], x["recoil"], RARITIES[x["tier"]])
        for x in moves
    ]
    types = ET.Element("Types", xmlns=CONTENT)
    ET.SubElement(types, "Default", Extension="rels",
                  ContentType="application/vnd.openxmlformats-package.relationships+xml")
    ET.SubElement(types, "Default", Extension="xml", ContentType="application/xml")
    for file, content_type in (
        ("workbook.xml", f"{SML_TYPE}.sheet.main+xml"), ("styles.xml", f"{SML_TYPE}.styles+xml"),
        ("worksheets/sheet1.xml", f"{SML_TYPE}.worksheet+xml"),
        ("worksheets/sheet2.xml", f"{SML_TYPE}.worksheet+xml"),
    ):
        ET.SubElement(types, "Override", PartName=f"/xl/{file}", ContentType=content_type)
    root_rels = ET.Element("Relationships", xmlns=PKG_REL)
    ET.SubElement(root_rels, "Relationship", Id="rId1", Type=f"{DOC_REL}/officeDocument", Target="xl/workbook.xml")
    workbook = ET.Element("workbook", {"xmlns": SML, "xmlns:r": DOC_REL})
    ET.SubElement(ET.SubElement(workbook, "bookViews"), "workbookView", activeTab="0")
    sheets = ET.SubElement(workbook, "sheets")
    rels = ET.Element("Relationships", xmlns=PKG_REL)
    for index, name in enumerate((SHEET_ITEMS, SHEET_MOVES), 1):
        rid = f"rId{index}"
        ET.SubElement(sheets, "sheet", {"name": name, "sheetId": str(index), "r:id": rid})
        ET.SubElement(rels, "Relationship", Id=rid, Type=f"{DOC_REL}/worksheet",
                      Target=f"worksheets/sheet{index}.xml")
    ET.SubElement(rels, "Relationship", Id="rId3", Type=f"{DOC_REL}/styles", Target="styles.xml")
    ET.SubElement(workbook, "calcPr", calcMode="autoNoTable", iterate="1", iterateCount="100", iterateDelta="0.001")
    return {
        "[Content_Types].xml": xml_bytes(types),
        "_rels/.rels": xml_bytes(root_rels),
        "xl/workbook.xml": xml_bytes(workbook),
        "xl/_rels/workbook.xml.rels": xml_bytes(rels),
        "xl/styles.xml": STYLES,
        "xl/worksheets/sheet1.xml": worksheet_xml(ITEM_HEADERS, ITEM_WIDTHS, item_rows),
        "xl/worksheets/sheet2.xml": worksheet_xml(MOVE_HEADERS, MOVE_WIDTHS, move_rows),
    }


def write_workbook(path, items, moves):
    from io import BytesIO

    parts = workbook_parts(items, moves)
    buffer = BytesIO()
    with ZipFile(buffer, "w") as archive:
        for part, value in parts.items():
            archive.writestr(ZipInfo(part), value, compress_type=ZIP_DEFLATED)
    write_bytes(path, buffer.getvalue())

    ns = {"s": SML, "r": DOC_REL, "p": PKG_REL, "c": CONTENT}
    with ZipFile(path) as archive:
        if set(archive.namelist()) != parts.keys() or archive.testzip() is not None:
            raise ValueError("XLSX ZIP 文件清单或 CRC 校验失败")
        roots = {part: ET.fromstring(archive.read(part)) for part in parts}
        manifest = roots["[Content_Types].xml"]
        if any(entry.attrib["PartName"][1:] not in roots for entry in manifest.findall("c:Override", ns)):
            raise ValueError("XLSX 内容类型声明指向不存在的文件")
        for prefix, name in (("", "_rels/.rels"), ("xl/", "xl/_rels/workbook.xml.rels")):
            for relation in roots[name].findall("p:Relationship", ns):
                if prefix + relation.attrib["Target"] not in roots:
                    raise ValueError(f"XLSX 关系指向不存在的文件 {relation.attrib['Target']}")
        sheets = roots["xl/workbook.xml"].findall("s:sheets/s:sheet", ns)
        if [sheet.attrib["name"] for sheet in sheets] != [SHEET_ITEMS, SHEET_MOVES]:
            raise ValueError("XLSX 工作表名称校验失败")
        for idx, headers, row_count in ((1, ITEM_HEADERS, len(items)), (2, MOVE_HEADERS, len(moves))):
            sheet = roots[f"xl/worksheets/sheet{idx}.xml"]
            rows = sheet.findall("s:sheetData/s:row", ns)
            bounds = f"A1:{chr(64 + len(headers))}{row_count + 1}"
            pane = sheet.find("s:sheetViews/s:sheetView/s:pane", ns)
            filter_ = sheet.find("s:autoFilter", ns)
            if (not rows or len(rows) != row_count + 1
                    or [cell.text for cell in rows[0].findall("s:c/s:is/s:t", ns)] != list(headers)
                    or any(len(row) != len(headers) for row in rows)
                    or pane is None or pane.get("ySplit") != "1" or pane.get("state") != "frozen"
                    or filter_ is None or filter_.get("ref") != bounds):
                raise ValueError(f"XLSX 第 {idx} 张表的表头、行列、冻结或筛选校验失败")
    return len(parts)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workers", type=int, default=16, help="并发请求数，默认为 16")
    parser.add_argument("--refresh-forms", action="store_true", help="更新 PokeAPI 清单和详情缓存")
    args = parser.parse_args()
    if args.workers < 1:
        parser.error("--workers 必须大于 0")

    forms = build_special_forms(read_json(DATA / "pokedex.json"), args.workers, args.refresh_forms)
    moves = build_moves(read_json(POKEMON / "src" / "data" / "moves.json"))
    items = build_held_items(read_json(POKEMON / "src" / "data" / "items.json"))
    missing_forms, missing_icons, fallbacks = build_art(forms, items, args.workers)
    if missing_forms:
        raise RuntimeError("特殊形态图和基础图均缺失 " + ", ".join(missing_forms))
    write_json(DATA / "special_forms.json", forms)
    write_json(DATA / "moves_gt80.json", moves)
    write_json(DATA / "held_items.json", items)
    workbook = ROOT / "docs" / "道具卡效果表.xlsx"
    parts = write_workbook(workbook, items, moves)

    counts = Counter(form["formType"] for form in forms)
    move_counts = Counter(RARITIES[move["tier"]] for move in moves)
    item_counts = Counter(item["category"] for item in items)
    print(f"special_forms  共 {len(forms)} 张，mega {counts['mega']}，gmax {counts['gmax']}，"
          f"ultra {counts['ultra']}（含究极异兽 {len(ULTRA_BEAST_IDS)}）")
    print(f"special 素材  缺图 {len(missing_forms)} 张，远程形态回退 {len(fallbacks)} 张")
    print(f"moves_gt80     共 {len(moves)} 张，" + "，".join(f"{rarity} {move_counts[rarity]}" for rarity in RARITIES.values()))
    print(f"held_items     共 {len(items)} 张，" + "，".join(f"{name} {count}" for name, count in item_counts.items()))
    print(f"items 图标     {len(items) - len(missing_icons)}/{len(items)} 张")
    print(f"XLSX           {workbook.stat().st_size:,} 字节，{parts} 个 ZIP 部件，CRC、XML、关系、表头、行列、冻结和筛选校验通过")


if __name__ == "__main__":
    main()
