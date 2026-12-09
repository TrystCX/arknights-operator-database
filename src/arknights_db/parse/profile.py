"""基础档案、六维综合体检评级（含加密符号语义）与画师解析。"""

from __future__ import annotations

import json
import re

from arknights_db.paths import OVERRIDES_DIR

EXAM_SCORE_MAP = {
    "卓越": 5,
    "优良": 4,
    "标准": 3,
    "普通": 2,
    "缺陷": 1,
}

EXAM_FIELD_MAP = {
    "物理强度": "exam_physical_strength",
    "战场机动": "exam_mobility",
    "生理耐受": "exam_physical_resilience",
    "战术规划": "exam_tactical_acumen",
    "战斗技巧": "exam_combat_skill",
    "源石技艺适应性": "exam_originium_arts_assimilation",
}

PROFILE_KEY_RE = re.compile(r"【([^】]+)】\s*([^【]*)")


def load_exam_special_rules() -> tuple[set[str], set[str]]:
    path = OVERRIDES_DIR / "exam_special_rules.json"
    if not path.exists():
        return set(), set()
    data = json.loads(path.read_text(encoding="utf-8"))
    return (
        set(data.get("non_arts_collab_or_special_operators", [])),
        set(data.get("super_secret_operators", [])),
    )


def normalize_birthday(raw_val: str) -> str:
    if not raw_val:
        return "未知"
    cleaned = raw_val.strip()
    m = re.search(r"(\d{1,2})\s*月\s*(\d{1,2})\s*日", cleaned)
    if m:
        return f"{int(m.group(1)):02d}-{int(m.group(2)):02d}"
    return cleaned


def parse_height_cm(raw_val: str) -> float | None:
    if not raw_val:
        return None
    m = re.search(r"(\d+(?:\.\d+)?)\s*(?:cm|厘米)", raw_val, re.IGNORECASE)
    return float(m.group(1)) if m else None


def classify_infection(raw_val: str) -> str:
    text = (raw_val or "").strip()
    if not text:
        return "未知"
    if "非感染者" in text or "未受" in text or "阴性" in text:
        return "非感染者"
    if "确认为感染者" in text or "阳性" in text or ("感染者" in text and "非感染者" not in text):
        return "感染者"
    return "未知/特殊"


def _extract_kv_blocks(text: str) -> dict[str, str]:
    result: dict[str, str] = {}
    for match in PROFILE_KEY_RE.finditer(text.replace("\r\n", "\n")):
        k = match.group(1).strip()
        v = " ".join(line.strip() for line in match.group(2).splitlines() if line.strip())
        result[k] = v
    return result


def classify_arts_special_type(
    arts_val: str,
    code_name: str,
    is_infected: str,
    is_collab: bool,
    non_arts_ops: set[str],
    super_secret_ops: set[str],
) -> str:
    val = (arts_val or "").strip()
    if val in EXAM_SCORE_MAP:
        return "常规评级"
    if "□" in val or "■" in val:
        if is_collab or code_name in non_arts_ops:
            return "加密_无适配/异界联动"
        if code_name in super_secret_ops or is_infected == "感染者":
            return "加密_超常规/机密"
        if is_infected == "非感染者":
            return "加密_无适配/异界联动"
        return "加密_超常规/机密"
    return "未检测/未知"


def parse_exam_rating(raw_val: str | None) -> tuple[str, int | None]:
    val = (raw_val or "").strip()
    if not val:
        return "未检测", None
    # 清理末尾偶发说明文字，优先匹配标准五级或方块符号
    for label, score in EXAM_SCORE_MAP.items():
        if val.startswith(label):
            return label, score
    if "□" in val or "■" in val:
        m = re.match(r"([□■]+)", val)
        return (m.group(1) if m else val), None
    return val, None


def build_illustrator_map(skin_table: dict) -> dict[str, str]:
    """从 skin_table.charSkins 提取每个 char_id 默认初始立绘的画师列表。"""
    result: dict[str, str] = {}
    for skin in (skin_table.get("charSkins") or {}).values():
        char_id = skin.get("charId")
        if not char_id:
            continue
        # 优先采用默认初始立绘（skinId 形如 char_xxx#1）
        skin_id = skin.get("skinId", "")
        is_default = skin_id.endswith("#1")
        drawers = [d.strip() for d in (skin.get("displaySkin") or {}).get("drawerList") or [] if d and d.strip()]
        if not drawers:
            continue
        if is_default or char_id not in result:
            result[char_id] = " / ".join(drawers)
    return result


def parse_profile_record(
    char_id: str,
    code_name: str,
    handbook_table: dict,
    is_collab: bool = False,
    illustrator_map: dict[str, str] | None = None,
) -> dict:
    """解析单个干员的基础档案、六维体检、画师与全量档案故事。"""
    hb_dict = handbook_table.get("handbookDict", {})
    # 升变形态共用阿米娅本体档案或自身档案
    entry = hb_dict.get(char_id) or (hb_dict.get("char_002_amiya") if "amiya" in char_id else {}) or {}

    draw_name = (entry.get("drawName") or "").strip()
    if not draw_name and illustrator_map:
        draw_name = illustrator_map.get(char_id, "") or (
            illustrator_map.get("char_002_amiya", "") if "amiya" in char_id else ""
        )

    basic_kv: dict[str, str] = {}
    exam_kv: dict[str, str] = {}
    profile_stories: list[dict] = []

    for section in entry.get("storyTextAudio") or []:
        title = (section.get("storyTitle") or "").strip()
        texts = [s.get("storyText", "") for s in (section.get("stories") or []) if s.get("storyText")]
        joined = "\n".join(texts).strip()
        if not joined:
            continue
        profile_stories.append({"title": title, "text": joined})
        if title == "基础档案":
            basic_kv = _extract_kv_blocks(joined)
        elif title == "综合体检测试":
            exam_kv = _extract_kv_blocks(joined)

    gender = basic_kv.get("性别", "未知").strip() or "未知"
    if gender not in {"男", "女", "未知", "未公开"}:
        gender = "未知" if "未知" in gender else ("未公开" if "未公开" in gender else gender)

    infection_text = basic_kv.get("矿石病感染情况", "")
    is_infected = classify_infection(infection_text)

    non_arts_ops, super_secret_ops = load_exam_special_rules()

    exam_out: dict[str, str | int | None] = {}
    for cn_key, field_name in EXAM_FIELD_MAP.items():
        rating_str, score = parse_exam_rating(exam_kv.get(cn_key))
        exam_out[field_name] = rating_str
        exam_out[f"{field_name}_score"] = score

    arts_raw = str(exam_out.get("exam_originium_arts_assimilation", ""))
    exam_out["arts_special_type"] = classify_arts_special_type(
        arts_raw,
        code_name,
        is_infected,
        is_collab,
        non_arts_ops,
        super_secret_ops,
    )

    height_raw = basic_kv.get("身高", "未知")
    return {
        "illustrator": draw_name or "未知",
        "gender": gender,
        "combat_experience": basic_kv.get("战斗经验", "未知"),
        "birthplace": basic_kv.get("出身地", "未知"),
        "birthday": normalize_birthday(basic_kv.get("生日", "")),
        "race": basic_kv.get("种族", "未知"),
        "height_raw": height_raw,
        "height_cm": parse_height_cm(height_raw),
        "infection_text": infection_text or "未知",
        "is_infected": is_infected,
        **exam_out,
        "profile_stories": profile_stories,
    }
