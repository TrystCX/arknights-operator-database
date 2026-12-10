"""合并解包数据与 PRTS 元数据，应用获取渠道枚举与卡池迁徙规则。"""

from __future__ import annotations

from arknights_db.parse.core import build_sub_profession_dict, parse_core_record
from arknights_db.parse.filters import (
    collect_regular_characters,
    load_excel_json,
)
from arknights_db.parse.profile import build_illustrator_map, parse_profile_record
from arknights_db.parse.prts_parser import parse_garrison_pools, parse_prts_release_table
from arknights_db.parse.skins import parse_operator_skins
from arknights_db.parse.story import extract_main_story_appearances, resolve_story_identities
from arknights_db.parse.voices import parse_all_voices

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
)

LIMITED_SERIES_HINTS = (
    ("春节", "限定寻访(春节)"),
    ("新年", "限定寻访(春节)"),
    ("夏季", "限定寻访(夏季)"),
    ("夏活", "限定寻访(夏季)"),
    ("周年", "限定寻访(庆典)"),
    ("庆典", "限定寻访(庆典)"),
    ("限定", "限定寻访"),
)


def classify_acquisition(
    prts_info: dict | None,
    rarity_num: int,
    is_limited_flag: bool,
) -> dict:
    """将 PRTS 原始获取描述标准化为 acq_tier1 / acq_tier2_list / is_collab / is_limited。"""
    if not prts_info:
        return {
            "cn_release_date": None,
            "cn_release_datetime": None,
            "initial_release_source": "未知",
            "acq_tier1": "未知",
            "acq_tier2_list": [],
            "is_collab": False,
            "is_limited": is_limited_flag,
        }

    cn_date = prts_info.get("cn_release_date")
    cn_dt = prts_info.get("cn_release_datetime")
    source = prts_info.get("initial_release_source") or ""
    raw_method = prts_info.get("raw_obtain_method") or ""
    combined_text = f"{source} {raw_method}"

    is_collab = any(kw in combined_text for kw in COLLAB_KEYWORDS)
    tier2: list[str] = []

    if is_collab and ("寻访" in combined_text or "抽取" in combined_text):
        tier2.append("联动寻访")
    if "限定寻访" in combined_text or is_limited_flag:
        if not is_collab:
            matched_lim = "限定寻访"
            for hint, label in LIMITED_SERIES_HINTS:
                if hint in combined_text:
                    matched_lim = label
                    break
            if matched_lim not in tier2:
                tier2.append(matched_lim)

    if "标准寻访" in combined_text or "常规寻访" in combined_text:
        # 2022-08-01 前实装的 5★/6★ 常驻寻访干员已迁入中坚寻访
        if cn_date and cn_date < "2022-08-01" and rarity_num in (5, 6) and not is_collab and not is_limited_flag:
            tier2.append("中坚寻访")
        else:
            tier2.append("标准寻访")
            if cn_date and cn_date < "2022-08-01" and rarity_num in (3, 4):
                tier2.append("中坚寻访")
    elif "中坚寻访" in combined_text:
        tier2.append("中坚寻访")

    if "公开招募" in combined_text:
        tier2.append("公开招募")
    if "主线" in combined_text:
        tier2.append("主线剧情赠送")
    if "活动" in combined_text or "SideStory" in combined_text or "故事集" in combined_text:
        tier2.append("活动赠送")
    if "记录修复" in combined_text:
        tier2.append("记录修复奖励")
    if "采购凭证" in combined_text or "红票" in combined_text:
        tier2.append("商店兑换(采购凭证)")
    if "信用" in combined_text:
        tier2.append("商店兑换(信用交易所)")
    if "危机合约" in combined_text or "机密圣所" in combined_text:
        tier2.append("商店兑换(危机合约/凭证)")
    if "集成战略" in combined_text:
        tier2.append("常驻玩法奖励(集成战略)")
    if any(k in combined_text for k in ("预约", "周年", "签到", "新手", "纪念")):
        if "限定寻访" not in combined_text:
            tier2.append("纪念/预约/常驻任务赠送")

    if not tier2 and raw_method:
        tier2.append(raw_method)

    # 去重保持顺序
    seen: set[str] = set()
    dedup_tier2 = []
    for item in tier2:
        if item not in seen:
            seen.add(item)
            dedup_tier2.append(item)

    gacha_tags = {"标准寻访", "中坚寻访", "限定寻访", "限定寻访(春节)", "限定寻访(庆典)", "限定寻访(夏季)", "联动寻访", "公开招募"}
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

    is_limited = any(t.startswith("限定寻访") or t == "联动寻访" for t in dedup_tier2)

    return {
        "cn_release_date": cn_date,
        "cn_release_datetime": cn_dt,
        "initial_release_source": source or "未知",
        "acq_tier1": tier1,
        "acq_tier2_list": dedup_tier2,
        "is_collab": is_collab,
        "is_limited": is_limited,
    }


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
    charword_table = load_excel_json("charword_table.json")
    story_review_table = load_excel_json("story_review_table.json")
    activity_table = load_excel_json("activity_table.json")

    sub_prof_dict = build_sub_profession_dict(uniequip_table)
    regular_chars = collect_regular_characters(char_table, patch_table, char_meta)
    prts_releases = parse_prts_release_table()
    garrison_map = parse_garrison_pools(regular_chars, activity_table)
    skins_by_char = parse_operator_skins(regular_chars, skin_table)
    illustrator_map = build_illustrator_map(skin_table)
    cv_by_char, voices_by_char = parse_all_voices(charword_table)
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
        )
        prts_info = prts_releases.get(core["code_name"])
        hb_entry = hb_dict.get(cid) or {}
        is_limited_hb = bool(hb_entry.get("isLimited", False))

        acq = classify_acquisition(prts_info, core["rarity_num"], is_limited_hb)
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

        person_id = fc.alter_base_char_id or fc.canonical_operator_id
        story_apps = main_story_map.get(person_id, [])
        story_chapters = [s["chapter_name"] for s in story_apps]
        raw_aliases = story_resolution.person_aliases.get(person_id, [])
        aliases = [
            a["name"]
            for a in raw_aliases
            if a["name"] not in (core["code_name"], core.get("appellation"))
        ]
        skin_info = skins_by_char.get(cid, {})
        g_phases = garrison_map.get(cid, [])

        operators.append(
            {
                **core,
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
                **profile,
                "main_story_appeared": len(story_apps) > 0,
                "main_story_chapters": story_chapters,
                "main_story_details": story_apps,
                "cv": cv,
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
        "story_review_table": story_review_table,
        "story_resolution": story_resolution,
        "operators": operators,
    }
