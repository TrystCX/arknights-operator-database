"""常规干员过滤、升变归组与异格关联解析。"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass

from arknights_db.paths import GAMEDATA_EXCEL_DIR, PRTS_RAW_DIR

VALID_PROFESSIONS = {
    "PIONEER",
    "WARRIOR",
    "TANK",
    "SNIPER",
    "CASTER",
    "MEDIC",
    "SUPPORT",
    "SPECIAL",
}

CLASS_CHANGE_META = {
    "char_002_amiya": ("char_002_amiya", "阿米娅", "术师"),
    "char_1001_amiya2": ("char_002_amiya", "阿米娅(近卫)", "近卫"),
    "char_1037_amiya3": ("char_002_amiya", "阿米娅(医疗)", "医疗"),
}


@dataclass
class FilteredCharacter:
    char_id: str
    raw: dict
    canonical_operator_id: str
    is_class_change: bool
    class_change_label: str | None
    alter_base_char_id: str | None
    alter_base_code_name: str | None
    is_alter: bool


def load_prts_exclusive_names() -> set[str]:
    """从 PRTS 专属干员页面提取模式专属单位名称集合，作为双重拦截兜底。"""
    path = PRTS_RAW_DIR / "exclusive_operators.json"
    if not path.exists():
        return set()
    content = json.loads(path.read_text(encoding="utf-8")).get("content", "")
    names = set(re.findall(r"\[\[([^\]|#]+)", content))
    return {n.strip() for n in names if n.strip()}


def extract_alter_relations(char_meta: dict, char_table: dict) -> dict[str, str]:
    """从 char_meta_table.spCharGroups 提取异格干员 -> 本体 char_id 映射。"""
    alter_to_base: dict[str, str] = {}
    sp_groups = char_meta.get("spCharGroups", {})
    for base_id, group_ids in sp_groups.items():
        if not isinstance(group_ids, list) or len(group_ids) <= 1:
            continue
        # 跳过阿米娅升变组（升变单独标记，不算异格）
        if base_id == "char_002_amiya":
            continue
        for cid in group_ids:
            if cid != base_id and cid in char_table:
                alter_to_base[cid] = base_id
    return alter_to_base


def collect_regular_characters(
    char_table: dict,
    patch_table: dict,
    char_meta: dict,
) -> list[FilteredCharacter]:
    """筛选全部常规可编队干员（含阿米娅升变形态，剔除模式专属/召唤物/不可获取单位）。"""
    exclusive_names = load_prts_exclusive_names()
    alter_to_base = extract_alter_relations(char_meta, char_table)
    results: list[FilteredCharacter] = []

    for char_id, raw in char_table.items():
        prof = raw.get("profession")
        if prof not in VALID_PROFESSIONS:
            continue
        if raw.get("isNotObtainable", False):
            continue
        name = (raw.get("name") or "").strip()
        if not name:
            continue
        # 若名称明确命中专属干员页的集成战略/卫戍协议临时单位名称（如 暮落(集成战略)）
        if name in exclusive_names and "(" in name:
            continue

        base_id = alter_to_base.get(char_id)
        base_name = char_table[base_id].get("name") if base_id and base_id in char_table else None
        is_cc = char_id in CLASS_CHANGE_META
        cc_label = CLASS_CHANGE_META[char_id][2] if is_cc else None

        results.append(
            FilteredCharacter(
                char_id=char_id,
                raw=raw,
                canonical_operator_id=CLASS_CHANGE_META[char_id][0] if is_cc else char_id,
                is_class_change=is_cc,
                class_change_label=cc_label,
                alter_base_char_id=base_id,
                alter_base_code_name=base_name,
                is_alter=base_id is not None,
            )
        )

    # 纳入阿米娅升变形态（char_patch_table.patchChars）
    patch_chars = patch_table.get("patchChars", {})
    for char_id, raw in patch_chars.items():
        if raw.get("profession") not in VALID_PROFESSIONS:
            continue
        is_cc = char_id in CLASS_CHANGE_META
        canonical_id = CLASS_CHANGE_META[char_id][0] if is_cc else char_id
        display_name = CLASS_CHANGE_META[char_id][1] if is_cc else raw.get("name", char_id)
        patched_raw = dict(raw)
        patched_raw["name"] = display_name
        results.append(
            FilteredCharacter(
                char_id=char_id,
                raw=patched_raw,
                canonical_operator_id=canonical_id,
                is_class_change=is_cc,
                class_change_label=CLASS_CHANGE_META[char_id][2] if is_cc else None,
                alter_base_char_id=None,
                alter_base_code_name=None,
                is_alter=False,
            )
        )

    return results


def load_excel_json(filename: str) -> dict:
    path = GAMEDATA_EXCEL_DIR / filename
    return json.loads(path.read_text(encoding="utf-8"))
