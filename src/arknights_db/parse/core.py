"""基础身份、72+ 职业分支、满级满潜战斗数值、天赋/技能/模组解析。"""

from __future__ import annotations

import re

PROFESSION_CN_MAP = {
    "PIONEER": "先锋",
    "WARRIOR": "近卫",
    "TANK": "重装",
    "SNIPER": "狙击",
    "CASTER": "术师",
    "MEDIC": "医疗",
    "SUPPORT": "辅助",
    "SPECIAL": "特种",
}

POSITION_CN_MAP = {
    "MELEE": "近战位",
    "RANGED": "远程位",
    "ALL": "近战/远程位",
}

RICH_TAG_RE = re.compile(r"<[^>]+>")


def strip_rich_text(text: str | None) -> str:
    """清除明日方舟富文本标签（如 <@ba.kw>、</>）并规范换行。"""
    if not text:
        return ""
    cleaned = RICH_TAG_RE.sub("", text)
    return cleaned.replace("\\n", "\n").strip()


def format_description(template: str | None, blackboard: list[dict] | None) -> str:
    """将技能/天赋描述模板中的 {key} 占位符替换为 blackboard 数值。"""
    text = strip_rich_text(template)
    if not text or not blackboard:
        return text
    bb_map = {item["key"]: item.get("value", item.get("valueStr", "")) for item in blackboard if "key" in item}

    def _repl(match: re.Match[str]) -> str:
        expr = match.group(1)
        if ":" in expr:
            key, fmt = expr.split(":", 1)
        else:
            key, fmt = expr, ""
        neg = key.startswith("-")
        lookup_key = key[1:] if neg else key
        val = bb_map.get(lookup_key)
        if val is None or isinstance(val, str):
            return str(val) if val is not None else match.group(0)
        num = -float(val) if neg else float(val)
        if "%" in fmt:
            pct = num * 100
            return f"{int(round(pct))}%" if abs(pct - round(pct)) < 1e-6 else f"{pct:.1f}%"
        return str(int(round(num))) if abs(num - round(num)) < 1e-6 else f"{num:.2f}"

    return re.sub(r"\{([^}]+)\}", _repl, text)


def build_sub_profession_dict(uniequip_table: dict) -> dict[str, dict]:
    """从 uniequip_table.subProfDict 动态提取全量职业分支字典。"""
    sub_prof_dict = uniequip_table.get("subProfDict", {})
    sub_to_prof = uniequip_table.get("subProfToProfDict", {})
    result: dict[str, dict] = {}
    for sub_id, info in sub_prof_dict.items():
        if sub_id.startswith("notchar"):
            continue
        prof_code = sub_to_prof.get(sub_id, "")
        result[sub_id] = {
            "sub_profession_id": sub_id,
            "sub_profession_name": info.get("subProfessionName", sub_id),
            "profession": PROFESSION_CN_MAP.get(prof_code, prof_code),
            "category": info.get("subProfessionCatagory", 0),
        }
    return result


def parse_rarity_num(rarity_val: str | int) -> int:
    """将 TIER_1~TIER_6 或整数统一转为 1~6。"""
    if isinstance(rarity_val, int):
        return rarity_val + 1 if rarity_val <= 5 else rarity_val
    m = re.search(r"(\d+)", str(rarity_val))
    return int(m.group(1)) if m else 1


def resolve_faction(raw: dict, team_table: dict) -> str:
    """按 teamId -> groupId -> nationId 优先级解析所属阵营/势力中文名。"""
    for key in ("teamId", "groupId", "nationId"):
        val = raw.get(key)
        if val and val in team_table:
            name = team_table[val].get("powerName")
            if name:
                return name
    return "未知"


def compute_max_stats(raw: dict) -> dict:
    """计算最高精英化满级 + 满信赖 + 满潜能属性及减费后最终部署费用。"""
    phases = raw.get("phases") or []
    last_phase = phases[-1] if phases else {}
    key_frames = last_phase.get("attributesKeyFrames") or []
    max_frame = key_frames[-1].get("data", {}) if key_frames else {}

    hp = float(max_frame.get("maxHp", 0))
    atk = float(max_frame.get("atk", 0))
    defense = float(max_frame.get("def", 0))
    res = float(max_frame.get("magicResistance", 0))
    cost = int(max_frame.get("cost", 0))
    block = int(max_frame.get("blockCnt", 0))
    atk_time = float(max_frame.get("baseAttackTime", 0))
    respawn = int(max_frame.get("respawnTime", 0))

    # 叠加满信赖加成
    favor_frames = raw.get("favorKeyFrames") or []
    if favor_frames:
        favor_data = favor_frames[-1].get("data", {})
        hp += float(favor_data.get("maxHp", 0))
        atk += float(favor_data.get("atk", 0))
        defense += float(favor_data.get("def", 0))
        res += float(favor_data.get("magicResistance", 0))

    # 叠加潜能加成（含减费、属性提升、再部署缩短、攻速/攻击间隔）
    for pot in raw.get("potentialRanks") or []:
        buff = pot.get("buff") or {}
        attrs = buff.get("attributes") or {}
        for mod in attrs.get("attributeModifiers") or []:
            attr_type = mod.get("attributeType")
            val = float(mod.get("value", 0))
            if attr_type == "COST":
                cost += int(round(val))
            elif attr_type == "MAX_HP":
                hp += val
            elif attr_type == "ATK":
                atk += val
            elif attr_type == "DEF":
                defense += val
            elif attr_type == "MAGIC_RESISTANCE":
                res += val
            elif attr_type == "RESPAWN_TIME":
                respawn += int(round(val))
            elif attr_type == "BLOCK_CNT":
                block += int(round(val))

    return {
        "max_hp": int(round(hp)),
        "max_atk": int(round(atk)),
        "max_def": int(round(defense)),
        "max_res": int(round(res)),
        "max_pot_dp_cost": max(0, cost),
        "max_pot_block": max(0, block),
        "base_attack_time": round(atk_time, 3),
        "respawn_time": max(0, respawn),
    }


def parse_talents(raw: dict) -> list[dict]:
    talents: list[dict] = []
    for t_group in raw.get("talents") or []:
        candidates = t_group.get("candidates") or []
        if not candidates:
            continue
        best = candidates[-1]
        talents.append(
            {
                "name": best.get("name") or "",
                "description": format_description(best.get("description"), best.get("blackboard")),
            }
        )
    return talents


def parse_skills(raw: dict, skill_table: dict) -> list[dict]:
    skills: list[dict] = []
    for idx, sk_ref in enumerate(raw.get("skills") or [], start=1):
        sk_id = sk_ref.get("skillId")
        if not sk_id or sk_id not in skill_table:
            continue
        sk_data = skill_table[sk_id]
        levels = sk_data.get("levels") or []
        if not levels:
            continue
        top = levels[-1]
        sp_data = top.get("spData") or {}
        skills.append(
            {
                "slot": idx,
                "skill_id": sk_id,
                "name": top.get("name", sk_id),
                "skill_type": top.get("skillType", ""),
                "sp_type": sp_data.get("spType", ""),
                "sp_cost": sp_data.get("spCost", 0),
                "init_sp": sp_data.get("initSp", 0),
                "duration": top.get("duration", 0),
                "description": format_description(top.get("description"), top.get("blackboard")),
            }
        )
    return skills


def parse_modules(char_id: str, uniequip_table: dict) -> list[dict]:
    equip_dict = uniequip_table.get("equipDict", {})
    char_equip = uniequip_table.get("charEquip", {})
    equip_ids = char_equip.get(char_id, [])
    modules: list[dict] = []
    for eq_id in equip_ids:
        eq = equip_dict.get(eq_id)
        if not eq:
            continue
        # 跳过初始默认无属性证章（type == INITIAL）
        if eq.get("type") == "INITIAL":
            continue
        modules.append(
            {
                "equip_id": eq_id,
                "name": eq.get("uniEquipName", ""),
                "type_name": f"{eq.get('typeName1', '')}-{eq.get('typeName2', '')}".strip("-"),
                "description": strip_rich_text(eq.get("uniEquipDesc")),
            }
        )
    return modules


def parse_core_record(
    char_id: str,
    raw: dict,
    sub_prof_dict: dict[str, dict],
    team_table: dict,
    skill_table: dict,
    uniequip_table: dict,
) -> dict:
    """解析单个干员的核心身份与战斗数值。"""
    rarity_num = parse_rarity_num(raw.get("rarity", 1))
    prof_code = raw.get("profession", "")
    sub_prof_id = raw.get("subProfessionId", "")
    sub_prof_info = sub_prof_dict.get(sub_prof_id, {})
    pos_code = raw.get("position", "")

    stats = compute_max_stats(raw)
    tags = [t.strip() for t in (raw.get("tagList") or []) if t and t.strip()]
    trait_text = format_description(raw.get("description"), None)

    return {
        "char_id": char_id,
        "code_name": raw.get("name", char_id),
        "appellation": raw.get("appellation", ""),
        "rarity_num": rarity_num,
        "rarity_label": f"{rarity_num}星",
        "profession": PROFESSION_CN_MAP.get(prof_code, prof_code),
        "profession_code": prof_code,
        "sub_profession": sub_prof_info.get("sub_profession_name", sub_prof_id),
        "sub_profession_id": sub_prof_id,
        "position": POSITION_CN_MAP.get(pos_code, pos_code),
        "faction": resolve_faction(raw, team_table),
        "tags": tags,
        "trait_text": trait_text,
        **stats,
        "talents": parse_talents(raw),
        "skills": parse_skills(raw, skill_table),
        "modules": parse_modules(char_id, uniequip_table),
    }
