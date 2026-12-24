"""合并解包数据与 PRTS 元数据，应用获取渠道枚举、卡池迁徙、限定/陪跑拆分与实装活动类型规则。"""

from __future__ import annotations

import json
import re
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

from arknights_db.parse.combat_mechanics import infer_combat_mechanics, load_combat_overrides
from arknights_db.parse.core import build_sub_profession_dict, parse_core_record
from arknights_db.parse.filters import (
    collect_regular_characters,
    load_excel_json,
)
from arknights_db.parse.profile import build_illustrator_map, parse_profile_record
from arknights_db.parse.prts_parser import parse_garrison_pools, parse_prts_release_table
from arknights_db.parse.skins import parse_operator_skins
from arknights_db.parse.story import extract_main_story_appearances, resolve_story_identities
from arknights_db.paths import OPERATOR_NICKNAMES_PATH, OVERRIDES_DIR
from arknights_db.parse.voices import parse_all_voices, parse_voice_packs

TZ_CN = timezone(timedelta(hours=8))
QUOTE_RE = re.compile(r"「([^」]+)」")

COLLAB_KEYWORDS = (
    "联动",
    "狩猎凯旋",
    "泡影迷踪",
    "梦中舞会",
    "圣城春日",
    "迷宫冒险",
    "源石尘行动",
    "水晶箭行动",
    "落叶逐火",
    "Ave Mujica",
    "吉兆呈祥",
    "好久不见",
    "泰拉饭",
    "无忧梦呓",
    "泡影苍霆",
    "月行水上",
    "精英战术专家",
)

ACQ_CATEGORY_ORDER = ("寻访抽取", "公开招募", "商店兑换", "免费赠送")


def _load_operator_nicknames(path: Path | None = None) -> dict[str, list[str]]:
    target = path or OPERATOR_NICKNAMES_PATH
    if not target.exists():
        return {}
    try:
        data = json.loads(target.read_text(encoding="utf-8"))
        raw = data.get("nicknames")
        return raw if isinstance(raw, dict) else {}
    except Exception:
        return {}


def _load_release_event_overrides(path: Path | None = None) -> dict[str, dict]:
    target = path or (OVERRIDES_DIR / "release_events.json")
    if not target.exists():
        return {}
    data = json.loads(target.read_text(encoding="utf-8"))
    by_date = data.get("by_date")
    return by_date if isinstance(by_date, dict) else {}


def _resolve_limited_series(cn_date: str | None, source: str) -> str:
    """将限定寻访归类为 春节限定 / 周年限定 / 夏季限定 / 半周年限定。"""
    s = source or ""
    if "春节" in s or "新年" in s:
        return "春节限定"
    if "夏季" in s or "夏活" in s:
        return "夏季限定"
    if cn_date and len(cn_date) >= 7:
        try:
            month = int(cn_date[5:7])
        except ValueError:
            month = 0
        if month in (1, 2):
            return "春节限定"
        if month in (4, 5):
            return "周年限定"
        if month in (7, 8):
            return "夏季限定"
        if month in (10, 11):
            return "半周年限定"
    return "其他限定"


def _build_limited_release_dates(prts_releases: dict[str, dict]) -> dict[str, str]:
    """收集所有真·限定寻访卡池的实装日期 -> 限定系列，用于匹配同期陪跑干员。"""
    lim_dates: dict[str, str] = {}
    for info in prts_releases.values():
        raw_m = info.get("raw_obtain_method") or ""
        src = info.get("initial_release_source") or ""
        dt = info.get("cn_release_date")
        if not dt:
            continue
        if "限定寻访" in raw_m and "联动" not in raw_m:
            lim_dates[dt] = _resolve_limited_series(dt, src)
    return lim_dates


def _map_acq_categories(tier2_list: list[str]) -> list[str]:
    cats: set[str] = set()
    for t in tier2_list:
        if t in ("标准寻访", "中坚寻访", "限定寻访", "联动寻访"):
            cats.add("寻访抽取")
        elif t == "公开招募":
            cats.add("公开招募")
        elif t in ("红票商店(采购凭证)", "信用交易所", "危机合约/凭证商店"):
            cats.add("商店兑换")
        else:
            cats.add("免费赠送")
    return [c for c in ACQ_CATEGORY_ORDER if c in cats]


def classify_acquisition(
    prts_info: dict | None,
    rarity_num: int,
    is_limited_hb: bool,
    limited_release_dates: dict[str, str] | None = None,
) -> dict:
    """
    精准拆分：
    - 真限定 (is_limited=True, 仅限限定寻访干员)
    - 限定陪跑 (is_limited_companion=True, 首发于限定池但进常驻池)
    - 联动 (is_collab=True, 含联动寻访与联动赠送)
    - 四大限定系列 (limited_series, 同时赋给真限定与限定陪跑)
    - 分级获取方式 (acq_categories + 统一后的 acq_tier2_list，已合并活动赠送与记录修复)
    """
    if not prts_info:
        return {
            "cn_release_date": None,
            "cn_release_datetime": None,
            "initial_release_source": "未知",
            "acq_tier1": "未知",
            "acq_categories": [],
            "acq_tier2_list": [],
            "is_collab": is_limited_hb,
            "is_limited": False,
            "is_limited_companion": False,
            "limited_series": None,
        }

    cn_date = prts_info.get("cn_release_date")
    cn_dt = prts_info.get("cn_release_datetime")
    source = prts_info.get("initial_release_source") or ""
    raw_method = prts_info.get("raw_obtain_method") or ""
    combined_text = f"{source} {raw_method}"
    lim_dates = limited_release_dates or {}

    is_collab = bool(
        is_limited_hb
        or "联动寻访" in raw_method
        or any(kw in combined_text for kw in COLLAB_KEYWORDS)
    )
    is_true_limited = ("限定寻访" in raw_method) and not is_collab
    is_limited_companion = bool(
        not is_true_limited
        and not is_collab
        and (
            ("限定寻访" in source)
            or (
                cn_date in lim_dates
                and ("标准寻访" in raw_method or "中坚寻访" in raw_method)
            )
        )
    )
    limited_series = (
        (lim_dates.get(cn_date or "") or _resolve_limited_series(cn_date, source))
        if (is_true_limited or is_limited_companion)
        else None
    )

    tier2: list[str] = []

    # 1. 寻访抽取类
    if is_collab and ("寻访" in raw_method or "寻访" in source):
        tier2.append("联动寻访")
    if is_true_limited:
        tier2.append("限定寻访")

    if "标准寻访" in raw_method or "常规寻访" in raw_method or (
        not raw_method and ("标准寻访" in source or "常规寻访" in source)
    ):
        # 2022-08-01 前实装的 5★/6★ 常驻寻访干员已迁入中坚寻访
        if cn_date and cn_date < "2022-08-01" and rarity_num in (5, 6) and not is_collab:
            tier2.append("中坚寻访")
        else:
            tier2.append("标准寻访")
            if cn_date and cn_date < "2022-08-01" and rarity_num in (3, 4):
                tier2.append("中坚寻访")
    elif "中坚寻访" in raw_method:
        tier2.append("中坚寻访")

    # 2. 公开招募
    if "公开招募" in raw_method or "公开招募" in source:
        tier2.append("公开招募")

    # 3. 商店兑换类（商店更新公告常带有“纪念活动”，须与活动赠送区分开）
    is_shop_entry = False
    if any(k in combined_text for k in ("采购凭证", "凭证交易所(采购)", "红票")):
        tier2.append("红票商店(采购凭证)")
        is_shop_entry = True
    if "信用" in combined_text:
        tier2.append("信用交易所")
        is_shop_entry = True
    if any(k in combined_text for k in ("危机合约", "机密圣所", "结晶圣所")):
        tier2.append("危机合约/凭证商店")
        is_shop_entry = True

    # 4. 免费赠送类（统一合并「活动赠送」与「记录修复奖励」）
    if "主线" in combined_text and not any(k in tier2 for k in ("标准寻访", "中坚寻访")):
        tier2.append("主线剧情赠送")
    elif "集成战略" in combined_text:
        tier2.append("常驻玩法奖励(集成战略)")
    elif not is_shop_entry:
        if any(k in raw_method for k in ("活动获得", "活动赠送", "记录修复")) or (
            not is_true_limited
            and not is_limited_companion
            and not any(k in raw_method for k in ("标准寻访", "中坚寻访", "联动寻访"))
            and (
                "SideStory" in source
                or "故事集" in source
                or "限时登录" in source
                or ("活动" in raw_method)
            )
        ):
            tier2.append("活动赠送(含记录修复)")
        elif any(k in combined_text for k in ("预约", "周年", "签到", "新手", "纪念", "愚人节", "公益", "尖灭测试")):
            if not is_true_limited and "联动寻访" not in tier2:
                tier2.append("纪念/预约/签到赠送")

    if not tier2 and raw_method:
        tier2.append(raw_method)

    dedup_tier2: list[str] = []
    seen: set[str] = set()
    for item in tier2:
        if item not in seen:
            seen.add(item)
            dedup_tier2.append(item)

    acq_categories = _map_acq_categories(dedup_tier2)
    gacha_tags = {"标准寻访", "中坚寻访", "限定寻访", "联动寻访", "公开招募"}
    has_gacha = any(t in gacha_tags for t in dedup_tier2)
    has_free = any(t not in gacha_tags for t in dedup_tier2)

    if has_gacha and has_free:
        tier1 = "抽取|赠送（双栖）"
    elif has_gacha:
        tier1 = "抽取"
    elif has_free:
        tier1 = "赠送（非抽取）"
    else:
        tier1 = "未知"

    return {
        "cn_release_date": cn_date,
        "cn_release_datetime": cn_dt,
        "initial_release_source": source or "未知",
        "acq_tier1": tier1,
        "acq_categories": acq_categories,
        "acq_tier2_list": dedup_tier2,
        "is_collab": is_collab,
        "is_limited": is_true_limited,
        "is_limited_companion": is_limited_companion,
        "limited_series": limited_series,
    }


def _clean_activity_title(src: str) -> str:
    s = (src or "").strip()
    if not s or s == "未知":
        return ""
    m = QUOTE_RE.search(s)
    if m and any(k in s for k in ("SideStory", "故事集", "集成战略", "限定寻访", "主线", "活动")):
        return m.group(1)
    return re.sub(r"^\[[^\]]+\]\s*", "", s).strip()


def _build_story_review_date_index(story_review_table: dict) -> dict[str, list[tuple[str, str]]]:
    by_date: dict[str, list[tuple[str, str]]] = defaultdict(list)
    for info in story_review_table.values():
        et = info.get("entryType")
        st = info.get("startTime") or 0
        if et in ("MAINLINE", "ACTIVITY", "MINI_ACTIVITY") and st > 0:
            dt = datetime.fromtimestamp(st, TZ_CN).strftime("%Y-%m-%d")
            name = (info.get("name") or "").strip()
            if name:
                by_date[dt].append((et, name))
    return by_date


def _find_story_review_event(
    date_str: str,
    by_date: dict[str, list[tuple[str, str]]],
) -> tuple[str, str] | None:
    try:
        d0 = datetime.strptime(date_str, "%Y-%m-%d")
    except ValueError:
        return None
    prio = {"MAINLINE": 0, "ACTIVITY": 1, "MINI_ACTIVITY": 2}
    for off in (0, -1, 1, -2, 2):
        k = (d0 + timedelta(days=off)).strftime("%Y-%m-%d")
        cands = by_date.get(k)
        if cands:
            return sorted(cands, key=lambda x: prio.get(x[0], 9))[0]
    return None


def classify_release_activity(
    acq: dict,
    story_review_by_date: dict[str, list[tuple[str, str]]],
    release_overrides: dict[str, dict],
) -> tuple[str, str]:
    """判定干员首发实装活动类型与活动名称（严格区分开服/主线/SS/故事集/联动/常规池/商店更新）。"""
    dt = acq.get("cn_release_date") or ""
    src = acq.get("initial_release_source") or ""
    tier2 = acq.get("acq_tier2_list") or []
    is_collab = bool(acq.get("is_collab"))

    if dt == "2019-04-30":
        return "开服实装", "公测开服"

    # 若首发源自明确主线/SideStory/故事集名称，优先清理命名
    ev_override = release_overrides.get(dt)
    nearby = _find_story_review_event(dt, story_review_by_date) if dt else None

    if is_collab:
        name = (nearby[1] if nearby else "") or _clean_activity_title(src) or "联动活动"
        return "联动活动", name

    if "常驻玩法奖励(集成战略)" in tier2 or "集成战略" in src:
        return "商店/公招/常驻更新", _clean_activity_title(src) or "集成战略"

    shop_or_recruit_only = all(
        t in (
            "公开招募",
            "红票商店(采购凭证)",
            "信用交易所",
            "危机合约/凭证商店",
            "纪念/预约/签到赠送",
        )
        for t in tier2
    ) and bool(tier2)
    if shop_or_recruit_only:
        return "商店/公招/常驻更新", _clean_activity_title(src) or "商店/公招更新"

    if ev_override:
        return ev_override.get("type", "主线章节"), ev_override.get("name", _clean_activity_title(src))

    if "主线" in src:
        return "主线章节", _clean_activity_title(src) or "主线章节"
    if "SideStory" in src:
        return "SideStory", _clean_activity_title(src) or "SideStory"
    if "故事集" in src:
        return "故事集", _clean_activity_title(src) or "故事集"

    if nearby:
        et, ev_name = nearby
        mapped = {
            "MAINLINE": "主线章节",
            "ACTIVITY": "SideStory",
            "MINI_ACTIVITY": "故事集",
        }.get(et, "常规卡池")
        return mapped, ev_name

    return "常规卡池", _clean_activity_title(src) or "标准寻访"


def build_unified_dataset() -> dict:
    """加载全部原始表并合并输出统一干员数据集。"""
    char_table = load_excel_json("character_table.json")
    patch_table = load_excel_json("char_patch_table.json")
    char_meta = load_excel_json("char_meta_table.json")
    handbook_table = load_excel_json("handbook_info_table.json")
    team_table = load_excel_json("handbook_team_table.json")
    skill_table = load_excel_json("skill_table.json")
    skin_table = load_excel_json("skin_table.json")
    uniequip_table = load_excel_json("uniequip_table.json")
    battle_equip_table = load_excel_json("battle_equip_table.json")
    range_table = load_excel_json("range_table.json")
    charword_table = load_excel_json("charword_table.json")
    story_review_table = load_excel_json("story_review_table.json")
    activity_table = load_excel_json("activity_table.json")

    sub_prof_dict = build_sub_profession_dict(uniequip_table)
    regular_chars = collect_regular_characters(char_table, patch_table, char_meta)
    prts_releases = parse_prts_release_table()
    limited_release_dates = _build_limited_release_dates(prts_releases)
    release_overrides = _load_release_event_overrides()
    story_review_by_date = _build_story_review_date_index(story_review_table)
    garrison_map = parse_garrison_pools(regular_chars, activity_table)
    combat_overrides = load_combat_overrides()
    skins_by_char = parse_operator_skins(regular_chars, skin_table)
    illustrator_map = build_illustrator_map(skin_table)
    cv_by_char, voices_by_char = parse_all_voices(charword_table)
    voice_packs_by_char = parse_voice_packs(charword_table, skins_by_char)
    nicknames_by_char = _load_operator_nicknames()
    story_resolution = resolve_story_identities(
        regular_chars,
        story_review_table=story_review_table,
        handbook_table=handbook_table,
    )
    main_story_map = extract_main_story_appearances(
        regular_chars,
        story_review_table,
        resolution=story_resolution,
    )

    hb_dict = handbook_table.get("handbookDict", {})
    operators: list[dict] = []

    for fc in regular_chars:
        cid = fc.char_id
        core = parse_core_record(
            cid,
            fc.raw,
            sub_prof_dict,
            team_table,
            skill_table,
            uniequip_table,
            battle_equip_table=battle_equip_table,
            range_table=range_table,
        )
        prts_info = prts_releases.get(core["code_name"])
        hb_entry = hb_dict.get(cid) or {}
        is_limited_hb = bool(hb_entry.get("isLimited", False))

        acq = classify_acquisition(
            prts_info,
            core["rarity_num"],
            is_limited_hb,
            limited_release_dates=limited_release_dates,
        )
        rel_act_type, rel_act_name = classify_release_activity(
            acq,
            story_review_by_date,
            release_overrides,
        )
        profile = parse_profile_record(
            cid,
            core["code_name"],
            handbook_table,
            is_collab=acq["is_collab"],
            illustrator_map=illustrator_map,
        )

        # 升变形态共用阿米娅语音或自身语音
        voices = voices_by_char.get(cid) or (
            voices_by_char.get("char_002_amiya", []) if fc.is_class_change else []
        )
        cv = cv_by_char.get(cid) or (
            cv_by_char.get("char_002_amiya", {}) if fc.is_class_change else {}
        )
        voice_packs = voice_packs_by_char.get(cid) or (
            voice_packs_by_char.get("char_002_amiya", []) if fc.is_class_change else []
        )

        person_id = fc.alter_base_char_id or fc.canonical_operator_id
        story_apps = main_story_map.get(person_id, [])
        story_chapters = [s["chapter_name"] for s in story_apps]
        raw_aliases = story_resolution.person_aliases.get(person_id, [])
        alias_seen = {core["code_name"], core.get("appellation")}
        aliases: list[str] = []
        for cand in [*(a["name"] for a in raw_aliases), *(nicknames_by_char.get(cid) or [])]:
            if cand and cand not in alias_seen:
                alias_seen.add(cand)
                aliases.append(cand)
        skin_info = skins_by_char.get(cid, {})
        g_phases = garrison_map.get(cid, [])
        combat_mech = infer_combat_mechanics(core, combat_overrides)

        operators.append(
            {
                **core,
                **combat_mech,
                "aliases": aliases,
                "skin_count": skin_info.get("skin_count", 0),
                "skin_brands": skin_info.get("skin_brands", []),
                "default_illusts": skin_info.get("default_illusts", []),
                "skins": skin_info.get("skins", []),
                "garrison_appeared": len(g_phases) > 0,
                "garrison_phases": g_phases,
                "canonical_operator_id": fc.canonical_operator_id,
                "is_class_change": fc.is_class_change,
                "class_change_label": fc.class_change_label,
                "is_alter": fc.is_alter,
                "alter_base_char_id": fc.alter_base_char_id,
                "alter_base_code_name": fc.alter_base_code_name,
                **acq,
                "release_activity_type": rel_act_type,
                "release_activity_name": rel_act_name,
                **profile,
                "main_story_appeared": len(story_apps) > 0,
                "main_story_chapters": story_chapters,
                "main_story_details": story_apps,
                "story_types": ["主线剧情"] if story_apps else [],
                "story_groups": [],
                "cv": cv,
                "voice_packs": voice_packs,
                "voice_count": len(voices),
                "voices": voices,
            }
        )

    # 按国服实装日期 + 星级 + 代号排序
    operators.sort(
        key=lambda op: (
            op["cn_release_date"] or "9999-12-31",
            op["rarity_num"],
            op["code_name"],
        )
    )

    return {
        "sub_professions": list(sub_prof_dict.values()),
        "operators": operators,
        "story_review_table": story_review_table,
        "story_resolution": story_resolution,
    }
