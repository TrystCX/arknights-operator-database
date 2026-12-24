"""干员「输出伤害类型」与「对空能力」自动规则推断 + 人工精校覆写。"""

from __future__ import annotations

import json
import re
from pathlib import Path

from arknights_db.paths import OVERRIDES_DIR

DAMAGE_ORDER = (
    "物理伤害",
    "法术伤害",
    "真实伤害",
    "元素伤害",
    "元素损伤",
    "无直接伤害(纯治疗/辅助)",
)

ANTI_AIR_NORMAL = "常态对空索敌"
ANTI_AIR_CONDITIONAL = "条件对空索敌"
ANTI_AIR_INDIRECT = "仅对空造成伤害（非直接索敌）"
ANTI_AIR_NONE = "无法对空"

ANTI_AIR_ORDER = (
    ANTI_AIR_NORMAL,
    ANTI_AIR_CONDITIONAL,
    ANTI_AIR_INDIRECT,
    ANTI_AIR_NONE,
)

# 74 个职业分支默认输出伤害基线
SUB_PROF_BASE_DAMAGE: dict[str, tuple[str, ...]] = {
    # 常规无直接伤害分支
    "医师": ("无直接伤害(纯治疗/辅助)",),
    "守望者": ("无直接伤害(纯治疗/辅助)",),
    "疗养师": ("无直接伤害(纯治疗/辅助)",),
    "群愈师": ("无直接伤害(纯治疗/辅助)",),
    "行医": ("无直接伤害(纯治疗/辅助)",),
    "链愈师": ("无直接伤害(纯治疗/辅助)",),
    "吟游者": ("无直接伤害(纯治疗/辅助)",),
    # 混合/法伤/元素分支
    "咒愈师": ("法术伤害",),
    "术战者": ("法术伤害",),
    "中坚术师": ("法术伤害",),
    "塑灵术师": ("法术伤害",),
    "扩散术师": ("法术伤害",),
    "秘术师": ("法术伤害",),
    "轰击术师": ("法术伤害",),
    "链术师": ("法术伤害",),
    "阵法术师": ("法术伤害",),
    "驭械术师": ("法术伤害",),
    "本源术师": ("法术伤害", "元素伤害"),
    "本源近卫": ("物理伤害", "元素伤害"),
    "本源铁卫": ("物理伤害", "元素损伤"),
    "驭法铁卫": ("物理伤害", "法术伤害"),
    "凝滞师": ("法术伤害",),
    "削弱者": ("法术伤害",),
    "召唤师": ("法术伤害",),
    "巫役": ("法术伤害", "元素损伤"),
    "护佑者": ("法术伤害",),
}

# 74 个职业分支默认对空基线
SUB_PROF_BASE_ANTI_AIR: dict[str, str] = {
    # 先锋
    "冲锋手": ANTI_AIR_NONE,
    "尖兵": ANTI_AIR_NONE,
    "情报官": ANTI_AIR_NORMAL,
    "战术家": ANTI_AIR_NORMAL,
    "执旗手": ANTI_AIR_NONE,
    "策士": ANTI_AIR_NONE,
    # 近卫
    "佣兵": ANTI_AIR_NONE,
    "剑豪": ANTI_AIR_NONE,
    "强攻手": ANTI_AIR_NONE,
    "撼地者": ANTI_AIR_NONE,
    "收割者": ANTI_AIR_NONE,
    "教官": ANTI_AIR_NONE,
    "斗士": ANTI_AIR_NONE,
    "无畏者": ANTI_AIR_NONE,
    "本源近卫": ANTI_AIR_NONE,
    "术战者": ANTI_AIR_NONE,
    "武者": ANTI_AIR_NONE,
    "解放者": ANTI_AIR_NONE,
    "重剑手": ANTI_AIR_NONE,
    "领主": ANTI_AIR_NORMAL,
    # 重装
    "不屈者": ANTI_AIR_NONE,
    "决战者": ANTI_AIR_NONE,
    "哨戒铁卫": ANTI_AIR_NORMAL,
    "守护者": ANTI_AIR_NONE,
    "本源铁卫": ANTI_AIR_NONE,
    "要塞": ANTI_AIR_NONE,
    "铁卫": ANTI_AIR_NONE,
    "驭法铁卫": ANTI_AIR_NONE,
    # 狙击
    "回环射手": ANTI_AIR_NORMAL,
    "投掷手": ANTI_AIR_NONE,
    "攻城手": ANTI_AIR_NORMAL,
    "散射手": ANTI_AIR_NORMAL,
    "炮手": ANTI_AIR_NORMAL,
    "猎手": ANTI_AIR_NORMAL,
    "神射手": ANTI_AIR_NORMAL,
    "裂空炮手": ANTI_AIR_NORMAL,
    "速射手": ANTI_AIR_NORMAL,
    "重射手": ANTI_AIR_NORMAL,
    "阵地射手": ANTI_AIR_NORMAL,
    # 术师
    "中坚术师": ANTI_AIR_NORMAL,
    "塑灵术师": ANTI_AIR_NORMAL,
    "扩散术师": ANTI_AIR_NORMAL,
    "本源术师": ANTI_AIR_NORMAL,
    "秘术师": ANTI_AIR_NORMAL,
    "轰击术师": ANTI_AIR_NORMAL,
    "链术师": ANTI_AIR_NORMAL,
    "阵法术师": ANTI_AIR_CONDITIONAL,
    "驭械术师": ANTI_AIR_NORMAL,
    # 医疗
    "医师": ANTI_AIR_NONE,
    "咒愈师": ANTI_AIR_NORMAL,
    "守望者": ANTI_AIR_NONE,
    "疗养师": ANTI_AIR_NONE,
    "群愈师": ANTI_AIR_NONE,
    "行医": ANTI_AIR_NONE,
    "链愈师": ANTI_AIR_NONE,
    # 辅助
    "凝滞师": ANTI_AIR_NORMAL,
    "削弱者": ANTI_AIR_NORMAL,
    "召唤师": ANTI_AIR_NORMAL,
    "吟游者": ANTI_AIR_NONE,
    "工匠": ANTI_AIR_NONE,
    "巫役": ANTI_AIR_NORMAL,
    "护佑者": ANTI_AIR_NORMAL,
    "游击手": ANTI_AIR_NONE,
    # 特种
    "伏击客": ANTI_AIR_NONE,
    "傀儡师": ANTI_AIR_NONE,
    "处决者": ANTI_AIR_NONE,
    "巡空者": ANTI_AIR_NORMAL,
    "怪杰": ANTI_AIR_NONE,
    "推击手": ANTI_AIR_NONE,
    "炼金师": ANTI_AIR_NORMAL,
    "行商": ANTI_AIR_NONE,
    "调度者": ANTI_AIR_CONDITIONAL,
    "钩索师": ANTI_AIR_NORMAL,
    "陷阱师": ANTI_AIR_NORMAL,
}

# 主动输出语境正则：避免把“自身受到法术伤害降低”、“吸收法术伤害”、“回复元素损伤”误判为输出伤害
_TRUE_DMG_RE = re.compile(
    r"(?:造成|附加|附带|反弹|转为|改为|变为|额外造成|视为|等价于|(?:使|令)[^。；\n]{0,20}受到)[^。；\n]{0,45}真实伤害"
    r"|伤害类型变为真实"
)
_ELEM_DMG_RE = re.compile(
    r"(?:造成|附加|附带|转为|改为|变为|额外造成|视为)[^。；\n]{0,45}元素伤害"
)
_ELEM_INJ_RE = re.compile(
    r"(?:造成|附加|附带|施加|积累|转为|额外造成)[^。；\n]{0,45}(?:元素损伤|凋亡损伤|灼燃损伤|神经损伤|侵蚀损伤)"
)
_ARTS_DMG_RE = re.compile(
    r"(?:造成|附加|附带|反弹|转为|改为|变为|额外造成|视为)[^。；\n]{0,45}(?:群体)?法术伤害"
)
_PHYS_DMG_RE = re.compile(
    r"(?:造成|附加|附带|反弹|转为|改为|变为|额外造成|视为)[^。；\n]{0,45}(?:群体)?物理伤害"
)

# 精准对空目标正则：避免把“子弹飞行速度”、“盾牌飞行”、“飞行的友方”、“对空庇护”误判为攻击空中敌人
_ANTI_AIR_SKILL_RE = re.compile(
    r"(?:攻击|锁定|优先攻击|击落|伤害)[^。；\n]{0,12}(?:空中|飞行(?:敌人|单位|目标))"
    r"|可以?(?:攻击|锁定)(?:空中|飞行(?:敌人|单位|目标))"
    r"|对(?:空中|飞行)(?:敌人|单位|目标)"
)
_NO_AIR_NEG_RE = re.compile(r"无法攻击空中|不能攻击空中|仅攻击地面|仅对地面")


def load_combat_overrides(path: Path | None = None) -> dict[str, dict]:
    """读取人工精校覆写表（overrides/combat_mechanics.json）。"""
    target = path or (OVERRIDES_DIR / "combat_mechanics.json")
    if not target.exists():
        return {}
    data = json.loads(target.read_text(encoding="utf-8"))
    ops = data.get("operators")
    return ops if isinstance(ops, dict) else {}


def _default_damage_for_record(core: dict) -> list[str]:
    sub = core.get("sub_profession", "")
    if sub in SUB_PROF_BASE_DAMAGE:
        return list(SUB_PROF_BASE_DAMAGE[sub])
    prof = core.get("profession", "")
    if prof == "医疗":
        return ["无直接伤害(纯治疗/辅助)"]
    if prof in ("术师", "辅助"):
        return ["法术伤害"]
    return ["物理伤害"]


def _default_anti_air_for_record(core: dict) -> str:
    sub = core.get("sub_profession", "")
    if sub in SUB_PROF_BASE_ANTI_AIR:
        return SUB_PROF_BASE_ANTI_AIR[sub]
    if core.get("position") == "远程位" and core.get("profession") != "医疗":
        return ANTI_AIR_NORMAL
    return ANTI_AIR_NONE


def _collect_combat_texts(core: dict) -> list[str]:
    texts: list[str] = []
    if core.get("trait_text"):
        texts.append(str(core["trait_text"]))
    for group_key in ("talents", "skills"):
        for item in core.get(group_key) or []:
            desc = item.get("description")
            if desc:
                texts.append(str(desc))
    for mod in core.get("modules") or []:
        stages = mod.get("stages") or []
        if stages:
            last_stage = stages[-1]
            for eff in last_stage.get("trait_effects") or []:
                desc = eff.get("description")
                if desc:
                    texts.append(str(desc))
            for eff in last_stage.get("talent_effects") or []:
                desc = eff.get("description")
                if desc:
                    texts.append(str(desc))
        elif mod.get("description") and not mod.get("story"):
            texts.append(str(mod["description"]))
    return texts


def infer_combat_mechanics(core: dict, overrides: dict[str, dict] | None = None) -> dict:
    """结合职业分支基线、技能天赋文本扫描和人工覆写，生成规范化输出伤害与对空能力。"""
    dmg_set = set(_default_damage_for_record(core))
    texts = _collect_combat_texts(core)

    for block in texts:
        # 按句拆分扫描，避免同一段内前半句“回复元素损伤”或“受到伤害”干扰
        for sent in re.split(r"[。；\n]+", block):
            if not sent.strip():
                continue
            if _TRUE_DMG_RE.search(sent):
                dmg_set.add("真实伤害")
            if _ELEM_DMG_RE.search(sent):
                dmg_set.add("元素伤害")
            if "回复" not in sent and "吸收" not in sent and _ELEM_INJ_RE.search(sent):
                dmg_set.add("元素损伤")
            is_self_mitigation = bool(re.search(r"受到[^。；\n]{0,16}(?:降低|减少|转移|吸收|变为)", sent))
            if not is_self_mitigation and "吸收" not in sent and _ARTS_DMG_RE.search(sent):
                dmg_set.add("法术伤害")
            if not is_self_mitigation and "吸收" not in sent and _PHYS_DMG_RE.search(sent):
                dmg_set.add("物理伤害")

    if len(dmg_set) > 1 and "无直接伤害(纯治疗/辅助)" in dmg_set:
        dmg_set.discard("无直接伤害(纯治疗/辅助)")

    anti_air = _default_anti_air_for_record(core)
    if anti_air == ANTI_AIR_NONE:
        for block in texts:
            for sent in re.split(r"[。；\n]+", block):
                if _NO_AIR_NEG_RE.search(sent):
                    continue
                if _ANTI_AIR_SKILL_RE.search(sent):
                    anti_air = ANTI_AIR_CONDITIONAL
                    break
            if anti_air != ANTI_AIR_NONE:
                break

    # 人工精校覆写（支持 char_id 或 code_name）
    if overrides:
        ov = overrides.get(core.get("char_id", "")) or overrides.get(core.get("code_name", ""))
        if ov:
            if ov.get("damage_types"):
                dmg_set = {x for x in ov["damage_types"] if x in DAMAGE_ORDER}
            if ov.get("anti_air_type") in ANTI_AIR_ORDER:
                anti_air = ov["anti_air_type"]

    damage_types = [d for d in DAMAGE_ORDER if d in dmg_set] or ["物理伤害"]
    return {
        "damage_types": damage_types,
        "anti_air_type": anti_air,
    }
