"""基础身份、72+ 职业分支、满级满潜与全阶段战斗数值、固定双天赋、全级技能与完整模组解析。"""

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

SKILL_TYPE_CN_MAP = {
    "MANUAL": "手动触发",
    "AUTO": "自动触发",
    "PASSIVE": "被动",
}

SP_TYPE_CN_MAP = {
    "INCREASE_WITH_TIME": "自动回复",
    "INCREASE_WHEN_ATTACK": "攻击回复",
    "INCREASE_WHEN_TAKEN_DAMAGE": "受击回复",
    "8": "被动",
    8: "被动",
}

POT_ATTR_KEY_MAP = {
    "MAX_HP": "max_hp",
    "ATK": "atk",
    "DEF": "def",
    "MAGIC_RESISTANCE": "magic_resistance",
    "COST": "cost",
    "RESPAWN_TIME": "respawn_time",
    "ATTACK_SPEED": "attack_speed",
    "BLOCK_CNT": "block_cnt",
}

EQUIP_ATTR_KEYS = (
    "max_hp",
    "atk",
    "def",
    "magic_resistance",
    "cost",
    "block_cnt",
    "attack_speed",
    "respawn_time",
)

TYPE2_DISPLAY_MAP = {
    "D": "Δ",
    "A": "α",
    "B": "β",
}

RICH_TAG_RE = re.compile(r"<[^>]+>")
PLACEHOLDER_RE = re.compile(r"\{([^}]+)\}")
SEMANTIC_TAG_RE = re.compile(r"<([@$])([a-zA-Z0-9_.]+)>([^<>]*)</>", re.DOTALL)


def strip_rich_text(text: str | None) -> str:
    """清除明日方舟富文本标签（如 <@ba.kw>、</>）并规范换行。"""
    if not text:
        return ""
    cleaned = RICH_TAG_RE.sub("", text)
    return cleaned.replace("\\n", "\n").strip()


def _substitute_placeholders(text: str, blackboard: list[dict] | None) -> str:
    if not text or not blackboard:
        return text
    bb_map = {
        str(item["key"]).lower(): item.get("value", item.get("valueStr", ""))
        for item in blackboard
        if "key" in item
    }

    def _repl(match: re.Match[str]) -> str:
        expr = match.group(1)
        if ":" in expr:
            key, fmt = expr.split(":", 1)
        else:
            key, fmt = expr, ""
        neg = key.startswith("-")
        lookup_key = (key[1:] if neg else key).lower()
        val = bb_map.get(lookup_key)
        if val is None or isinstance(val, str):
            return str(val) if val is not None else match.group(0)
        num = -float(val) if neg else float(val)
        if "%" in fmt:
            pct = num * 100
            return f"{int(round(pct))}%" if abs(pct - round(pct)) < 1e-6 else f"{pct:.1f}%"
        return str(int(round(num))) if abs(num - round(num)) < 1e-6 else f"{num:.2f}"

    return PLACEHOLDER_RE.sub(_repl, text)


def format_description(template: str | None, blackboard: list[dict] | None) -> str:
    """将技能/天赋描述模板中的 {key} 占位符替换为 blackboard 数值，并输出纯文本。"""
    text = strip_rich_text(template)
    if not text:
        return ""
    return _substitute_placeholders(text, blackboard)


def format_rich_description(template: str | None, blackboard: list[dict] | None) -> str:
    """将模板占位符替换为数值，并保留受控语义标签 [[vup|...]] / [[vdown|...]] / [[kw|...]]。"""
    if not template:
        return ""
    text = _substitute_placeholders(template.replace("\\n", "\n"), blackboard)

    def _tag_repl(match: re.Match[str]) -> str:
        prefix, tag_name, inner = match.group(1), match.group(2), match.group(3)
        if not inner:
            return ""
        low = tag_name.lower()
        if prefix == "@" and "vup" in low:
            return f"[[vup|{inner}]]"
        if prefix == "@" and "vdown" in low:
            return f"[[vdown|{inner}]]"
        return f"[[kw|{inner}]]"

    # 从内到外展开可能存在的两层嵌套标签（如 <@ba.vup><$ba.stun>...</></>）
    prev = None
    while prev != text:
        prev = text
        text = SEMANTIC_TAG_RE.sub(_tag_repl, text)

    return RICH_TAG_RE.sub("", text).strip()


def parse_unlock_phase(cond: dict | None) -> int:
    """将 PHASE_0 / PHASE_1 / PHASE_2 转为整数 0 / 1 / 2。"""
    if not cond:
        return 0
    phase = cond.get("phase", 0)
    if isinstance(phase, int):
        return max(0, phase)
    m = re.search(r"(\d+)", str(phase))
    return int(m.group(1)) if m else 0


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


def _extract_frame_stats(data: dict) -> dict:
    return {
        "max_hp": int(round(float(data.get("maxHp", 0)))),
        "atk": int(round(float(data.get("atk", 0)))),
        "def": int(round(float(data.get("def", 0)))),
        "magic_resistance": round(float(data.get("magicResistance", 0)), 1),
        "cost": int(round(float(data.get("cost", 0)))),
        "block_cnt": int(round(float(data.get("blockCnt", 0)))),
        "base_attack_time": round(float(data.get("baseAttackTime", 0)), 3),
        "respawn_time": int(round(float(data.get("respawnTime", 0)))),
        "attack_speed": round(float(data.get("attackSpeed", 100.0)), 1),
    }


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

    # 叠加潜能加成（含减费、属性提升、再部署缩短、阻挡变化）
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


def parse_combat_profile(raw: dict) -> tuple[dict, set[str]]:
    """解析多阶段属性曲线、信赖加成、潜能增益与动态分支特性候选。"""
    used_ranges: set[str] = set()
    phases_out: list[dict] = []
    for idx, ph in enumerate(raw.get("phases") or []):
        kfs = ph.get("attributesKeyFrames") or []
        min_data = kfs[0].get("data", {}) if kfs else {}
        max_data = kfs[-1].get("data", {}) if kfs else {}
        range_id = ph.get("rangeId") or None
        if range_id:
            used_ranges.add(range_id)
        phases_out.append(
            {
                "phase": idx,
                "max_level": int(ph.get("maxLevel") or 1),
                "range_id": range_id,
                "min_stats": _extract_frame_stats(min_data),
                "max_stats": _extract_frame_stats(max_data),
            }
        )

    favor_frames = raw.get("favorKeyFrames") or []
    favor_data = favor_frames[-1].get("data", {}) if favor_frames else {}
    favor_out = {
        "max_hp": int(round(float(favor_data.get("maxHp", 0)))),
        "atk": int(round(float(favor_data.get("atk", 0)))),
        "def": int(round(float(favor_data.get("def", 0)))),
        "magic_resistance": round(float(favor_data.get("magicResistance", 0)), 1),
    }

    potentials_out: list[dict] = []
    for idx, pot in enumerate(raw.get("potentialRanks") or [], start=2):
        modifiers: dict[str, float | int] = {}
        buff = pot.get("buff") or {}
        attrs = buff.get("attributes") or {}
        for mod in attrs.get("attributeModifiers") or []:
            key = POT_ATTR_KEY_MAP.get(mod.get("attributeType", ""))
            if not key:
                continue
            val = float(mod.get("value", 0))
            if abs(val) < 1e-9:
                continue
            if key in ("max_hp", "atk", "def", "cost", "respawn_time", "block_cnt"):
                modifiers[key] = modifiers.get(key, 0) + int(round(val))
            else:
                modifiers[key] = round(float(modifiers.get(key, 0)) + val, 2)
        potentials_out.append(
            {
                "rank": idx,
                "description": strip_rich_text(pot.get("description")),
                "modifiers": modifiers,
            }
        )

    base_desc = raw.get("description") or ""
    trait_obj = raw.get("trait") or {}
    trait_cands_raw = trait_obj.get("candidates") or []
    trait_candidates: list[dict] = []
    if trait_cands_raw:
        for cand in trait_cands_raw:
            tpl = cand.get("overrideDescripton") or base_desc
            bb = cand.get("blackboard")
            trait_candidates.append(
                {
                    "unlock_phase": parse_unlock_phase(cand.get("unlockCondition")),
                    "required_potential": int(cand.get("requiredPotentialRank") or 0),
                    "description": format_description(tpl, bb),
                    "rich_description": format_rich_description(tpl, bb),
                }
            )
        trait_candidates.sort(key=lambda x: (x["unlock_phase"], x["required_potential"]))
    else:
        trait_candidates.append(
            {
                "unlock_phase": 0,
                "required_potential": 0,
                "description": format_description(base_desc, None),
                "rich_description": format_rich_description(base_desc, None),
            }
        )

    combat_profile = {
        "phases": phases_out,
        "favor": favor_out,
        "potentials": potentials_out,
        "trait_candidates": trait_candidates,
        "ranges": {},
    }
    return combat_profile, used_ranges


def parse_talents(raw: dict) -> list[dict]:
    """解析可见干员天赋（严格过滤 isHideTalent 与空占位，全库收敛为 0~2 槽位）。"""
    talents: list[dict] = []
    for t_group in raw.get("talents") or []:
        raw_cands = t_group.get("candidates") or []
        visible_cands = [
            c
            for c in raw_cands
            if not c.get("isHideTalent") and (c.get("name") or c.get("description"))
        ]
        if not visible_cands:
            continue
        parsed_cands = [
            {
                "name": c.get("name") or "",
                "unlock_phase": parse_unlock_phase(c.get("unlockCondition")),
                "unlock_level": int((c.get("unlockCondition") or {}).get("level") or 1),
                "required_potential": int(c.get("requiredPotentialRank") or 0),
                "description": format_description(c.get("description"), c.get("blackboard")),
                "rich_description": format_rich_description(c.get("description"), c.get("blackboard")),
            }
            for c in visible_cands
        ]
        best = parsed_cands[-1]
        talents.append(
            {
                "slot": len(talents),
                "name": best["name"],
                "description": best["description"],
                "rich_description": best["rich_description"],
                "candidates": parsed_cands,
            }
        )
    return talents


def parse_skills(raw: dict, skill_table: dict) -> tuple[list[dict], set[str]]:
    """解析干员全部技能及其 1~7/10 级完整数值与攻击范围。"""
    skills: list[dict] = []
    used_ranges: set[str] = set()
    for idx, sk_ref in enumerate(raw.get("skills") or [], start=1):
        sk_id = sk_ref.get("skillId")
        if not sk_id or sk_id not in skill_table:
            continue
        sk_data = skill_table[sk_id]
        raw_levels = sk_data.get("levels") or []
        if not raw_levels:
            continue
        parsed_levels: list[dict] = []
        for lv_idx, lv in enumerate(raw_levels, start=1):
            sp_data = lv.get("spData") or {}
            range_id = lv.get("rangeId") or None
            if range_id:
                used_ranges.add(range_id)
            parsed_levels.append(
                {
                    "level": lv_idx,
                    "sp_cost": int(sp_data.get("spCost", 0)),
                    "init_sp": int(sp_data.get("initSp", 0)),
                    "duration": round(float(lv.get("duration", 0)), 2),
                    "range_id": range_id,
                    "description": format_description(lv.get("description"), lv.get("blackboard")),
                    "rich_description": format_rich_description(lv.get("description"), lv.get("blackboard")),
                }
            )
        top = raw_levels[-1]
        top_parsed = parsed_levels[-1]
        top_sp = top.get("spData") or {}
        skill_type = top.get("skillType", "")
        sp_type = top_sp.get("spType", "")
        skills.append(
            {
                "slot": idx,
                "skill_id": sk_id,
                "name": top.get("name", sk_id),
                "skill_type": skill_type,
                "skill_type_label": SKILL_TYPE_CN_MAP.get(str(skill_type), str(skill_type)),
                "sp_type": sp_type,
                "sp_type_label": SP_TYPE_CN_MAP.get(sp_type, SP_TYPE_CN_MAP.get(str(sp_type), str(sp_type))),
                "sp_cost": top_parsed["sp_cost"],
                "init_sp": top_parsed["init_sp"],
                "duration": top_parsed["duration"],
                "description": top_parsed["description"],
                "max_level": len(parsed_levels),
                "levels": parsed_levels,
            }
        )
    return skills, used_ranges


def _parse_module_attributes(attr_bb: list[dict] | None) -> dict[str, float | int]:
    attrs: dict[str, float | int] = {}
    for item in attr_bb or []:
        key = str(item.get("key") or "").lower()
        if key not in EQUIP_ATTR_KEYS:
            continue
        val = float(item.get("value", 0))
        if abs(val) < 1e-9:
            continue
        if key in ("max_hp", "atk", "def", "cost", "block_cnt", "respawn_time"):
            attrs[key] = int(round(val))
        else:
            attrs[key] = round(val, 2)
    return attrs


def parse_modules(
    char_id: str,
    uniequip_table: dict,
    battle_equip_table: dict | None = None,
) -> tuple[list[dict], set[str]]:
    """联合解析 uniequip_table 元信息与 battle_equip_table 三阶战斗数据。"""
    equip_dict = uniequip_table.get("equipDict", {})
    char_equip = uniequip_table.get("charEquip", {})
    mission_dict = uniequip_table.get("missionList", {})
    battle_dict = battle_equip_table or {}
    used_ranges: set[str] = set()

    equip_ids = char_equip.get(char_id, [])
    modules: list[dict] = []
    for eq_id in equip_ids:
        eq = equip_dict.get(eq_id)
        if not eq or eq.get("type") == "INITIAL":
            continue

        t1 = str(eq.get("typeName1") or "")
        t2_raw = str(eq.get("typeName2") or "")
        t2_disp = TYPE2_DISPLAY_MAP.get(t2_raw, t2_raw)
        type_name = f"{t1}-{t2_disp}".strip("-")

        missions: list[str] = []
        for mid in eq.get("missionList") or []:
            m_info = mission_dict.get(mid)
            if m_info and m_info.get("desc"):
                missions.append(strip_rich_text(m_info.get("desc")))

        stages: list[dict] = []
        battle_eq = battle_dict.get(eq_id) or {}
        for ph in battle_eq.get("phases") or []:
            stage_level = int(ph.get("equipLevel") or len(stages) + 1)
            attrs = _parse_module_attributes(ph.get("attributeBlackboard"))
            trait_effects: list[dict] = []
            talent_effects: list[dict] = []
            seen_traits: set[tuple[str, int, str]] = set()
            seen_talents: set[tuple[int, int, str]] = set()
            range_override_id: str | None = None

            for part in ph.get("parts") or []:
                # 跳过召唤物镜像，避免凯尔希/麦哲伦等干员出现重复描述
                if part.get("isToken"):
                    continue

                tr_bundle = part.get("overrideTraitDataBundle") or {}
                for cand in tr_bundle.get("candidates") or []:
                    ov_tpl = cand.get("overrideDescripton")
                    add_tpl = cand.get("additionalDescription")
                    tpl = ov_tpl or add_tpl
                    if not tpl:
                        continue
                    mode = "override" if ov_tpl else "add"
                    req_pot = int(cand.get("requiredPotentialRank") or 0)
                    bb = cand.get("blackboard")
                    desc = format_description(tpl, bb)
                    if not desc:
                        continue
                    dedup_key = (mode, req_pot, desc)
                    if dedup_key in seen_traits:
                        continue
                    seen_traits.add(dedup_key)
                    trait_effects.append(
                        {
                            "mode": mode,
                            "required_potential": req_pot,
                            "description": desc,
                            "rich_description": format_rich_description(tpl, bb),
                        }
                    )

                tl_bundle = part.get("addOrOverrideTalentDataBundle") or {}
                for cand in tl_bundle.get("candidates") or []:
                    # 攻击范围扩展即使标记为 isHideTalent 也必须捕获（如夜莺 y-3）
                    if cand.get("displayRangeId") and cand.get("rangeId"):
                        range_override_id = str(cand["rangeId"])
                        used_ranges.add(range_override_id)

                    if cand.get("isHideTalent"):
                        continue
                    tpl = cand.get("upgradeDescription") or cand.get("description")
                    if not tpl:
                        continue
                    t_idx = int(cand.get("talentIndex", -1))
                    req_pot = int(cand.get("requiredPotentialRank") or 0)
                    bb = cand.get("blackboard")
                    desc = format_description(tpl, bb)
                    if not desc:
                        continue
                    dedup_key = (t_idx, req_pot, desc)
                    if dedup_key in seen_talents:
                        continue
                    seen_talents.add(dedup_key)
                    talent_effects.append(
                        {
                            "talent_index": t_idx,
                            "name": cand.get("name") or "",
                            "required_potential": req_pot,
                            "description": desc,
                            "rich_description": format_rich_description(tpl, bb),
                        }
                    )

            stages.append(
                {
                    "level": stage_level,
                    "attributes": attrs,
                    "trait_effects": trait_effects,
                    "talent_effects": talent_effects,
                    "range_override_id": range_override_id,
                }
            )

        story_text = strip_rich_text(eq.get("uniEquipDesc"))
        summary_desc = ""
        if stages and stages[0]["trait_effects"]:
            summary_desc = stages[0]["trait_effects"][0]["description"]

        modules.append(
            {
                "equip_id": eq_id,
                "name": eq.get("uniEquipName", ""),
                "type_name": type_name,
                "type_code": t2_raw,
                "shining_color": eq.get("equipShiningColor") or "grey",
                "is_special": bool(eq.get("isSpecialEquip")),
                "special_desc": strip_rich_text(eq.get("specialEquipDesc")),
                "unlock_phase": parse_unlock_phase({"phase": eq.get("unlockEvolvePhase")}),
                "unlock_level": int(eq.get("unlockLevel") or 0),
                "missions": missions,
                "story": story_text,
                "description": summary_desc or story_text,
                "stages": stages,
            }
        )
    return modules, used_ranges


def parse_core_record(
    char_id: str,
    raw: dict,
    sub_prof_dict: dict[str, dict],
    team_table: dict,
    skill_table: dict,
    uniequip_table: dict,
    battle_equip_table: dict | None = None,
    range_table: dict | None = None,
) -> dict:
    """解析单个干员的核心身份、战斗曲线、双天赋、全级技能与完整模组。"""
    rarity_num = parse_rarity_num(raw.get("rarity", 1))
    prof_code = raw.get("profession", "")
    sub_prof_id = raw.get("subProfessionId", "")
    sub_prof_info = sub_prof_dict.get(sub_prof_id, {})
    pos_code = raw.get("position", "")

    stats = compute_max_stats(raw)
    combat, combat_ranges = parse_combat_profile(raw)
    skills, skill_ranges = parse_skills(raw, skill_table)
    modules, module_ranges = parse_modules(char_id, uniequip_table, battle_equip_table)

    all_ranges = combat_ranges | skill_ranges | module_ranges
    if range_table:
        combat["ranges"] = {
            rid: [{"row": int(g["row"]), "col": int(g["col"])} for g in (range_table[rid].get("grids") or [])]
            for rid in sorted(all_ranges)
            if rid in range_table
        }

    tags = [t.strip() for t in (raw.get("tagList") or []) if t and t.strip()]
    trait_text = combat["trait_candidates"][-1]["description"] if combat["trait_candidates"] else ""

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
        "skills": skills,
        "modules": modules,
        "module_count": len(modules),
        "combat": combat,
    }
