"""查询层（纯函数，接收连接，便于单测）。"""

from __future__ import annotations

import json
import sqlite3
from collections import Counter

JSON_COLUMNS = {
    "acq_tier2_json": "acq_tier2_list",
    "acq_categories_json": "acq_categories",
    "tags_json": "tags",
    "main_story_chapters_json": "main_story_chapters",
    "aliases_json": "aliases",
    "skin_brands_json": "skin_brands",
    "garrison_phases_json": "garrison_phases",
    "damage_types_json": "damage_types",
    "story_types_json": "story_types",
    "story_groups_json": "story_groups",
}
BOOL_COLUMNS = (
    "is_class_change",
    "is_alter",
    "is_collab",
    "is_limited",
    "is_limited_companion",
    "main_story_appeared",
    "garrison_appeared",
)

LITE_COLUMNS = [
    "char_id", "canonical_operator_id", "code_name", "appellation", "rarity_num",
    "profession", "sub_profession", "position", "faction", "race", "birthplace", "gender",
    "is_infected", "exam_physical_strength", "exam_mobility", "exam_physical_resilience",
    "exam_tactical_acumen", "exam_combat_skill", "exam_originium_arts_assimilation",
    "arts_special_type", "cn_release_date", "acq_tier1", "acq_categories_json", "acq_tier2_json", "tags_json",
    "is_class_change", "class_change_label", "is_alter", "alter_base_char_id", "is_collab",
    "is_limited", "is_limited_companion", "limited_series", "release_activity_type", "release_activity_name",
    "main_story_appeared", "story_types_json", "story_groups_json",
    "max_pot_dp_cost", "max_pot_block", "max_hp",
    "max_atk", "max_def", "max_res", "illustrator", "avatar_path", "aliases_json",
    "skin_count", "skin_brands_json", "garrison_appeared", "garrison_phases_json",
    "damage_types_json", "anti_air_type",
]

EXAM_FIELDS = [
    "exam_physical_strength", "exam_mobility", "exam_physical_resilience",
    "exam_tactical_acumen", "exam_combat_skill", "exam_originium_arts_assimilation",
]


def _row_to_dict(row: sqlite3.Row) -> dict:
    data = dict(row)
    for col, key in JSON_COLUMNS.items():
        if col in data:
            raw = data.pop(col)
            data[key] = json.loads(raw) if raw else []
    for col in BOOL_COLUMNS:
        if col in data:
            data[col] = bool(data[col])
    return data


def get_meta(conn: sqlite3.Connection) -> dict:
    total, unique = conn.execute(
        "SELECT COUNT(*), COUNT(DISTINCT canonical_operator_id) FROM operators"
    ).fetchone()
    latest = conn.execute("SELECT MAX(cn_release_date) FROM operators").fetchone()[0]
    voices = conn.execute("SELECT COUNT(*) FROM operator_voices").fetchone()[0]
    return {"total_records": total, "unique_operators": unique, "latest_release": latest, "voice_lines": voices}


def get_timeline(conn: sqlite3.Connection) -> list[dict]:
    """返回按实装日期升序排列的全部编年史版本节点。"""
    rows = conn.execute(
        "SELECT release_date, year, month_day, title, event_type, operator_count, record_count, "
        "rep_operators_json, operator_names_json FROM dict_timeline_events ORDER BY release_date ASC"
    ).fetchall()
    out: list[dict] = []
    for r in rows:
        d = dict(r)
        d["rep_operators"] = json.loads(d.pop("rep_operators_json") or "[]")
        d["operator_names"] = json.loads(d.pop("operator_names_json") or "[]")
        out.append(d)
    return out


def list_operators_lite(conn: sqlite3.Connection) -> list[dict]:
    rows = conn.execute(
        f"SELECT {', '.join(LITE_COLUMNS)} FROM operators ORDER BY cn_release_date DESC, rarity_num DESC, code_name"
    ).fetchall()
    return [_row_to_dict(r) for r in rows]


def get_facets(conn: sqlite3.Connection) -> dict:
    """各维度取值与计数；多值字段（标签、获取方式）逐值计数。"""
    ops = list_operators_lite(conn)
    single = ["rarity_num", "profession", "position", "faction", "race", "birthplace",
              "gender", "is_infected", "arts_special_type", "acq_tier1", "skin_count",
              "anti_air_type", "limited_series", "release_activity_type", "max_pot_block", *EXAM_FIELDS]
    facets: dict[str, list[dict] | dict[str, int]] = {}
    for field in single:
        cnt = Counter(op[field] for op in ops if op[field] not in (None, ""))
        facets[field] = [{"value": v, "count": c} for v, c in cnt.most_common()]
    for field in ("tags", "acq_categories", "acq_tier2_list", "skin_brands", "garrison_phases", "damage_types", "story_types", "story_groups"):
        cnt = Counter(v for op in ops for v in op[field])
        facets[field] = [{"value": v, "count": c} for v, c in cnt.most_common()]
    years = Counter((op["cn_release_date"] or "")[:4] for op in ops if op["cn_release_date"])
    facets["release_year"] = [{"value": y, "count": c} for y, c in sorted(years.items())]

    flag_defs = (
        ("限定", lambda o: bool(o.get("is_limited"))),
        ("限定陪跑", lambda o: bool(o.get("is_limited_companion"))),
        ("联动", lambda o: bool(o.get("is_collab"))),
        ("异格", lambda o: bool(o.get("is_alter"))),
        ("升变形态", lambda o: bool(o.get("is_class_change"))),
        ("卫戍协议登场", lambda o: bool(o.get("garrison_appeared"))),
    )
    facets["flag"] = [
        {"value": label, "count": sum(1 for op in ops if pred(op))}
        for label, pred in flag_defs
    ]
    if ops:
        costs = [op["max_pot_dp_cost"] for op in ops if op.get("max_pot_dp_cost") is not None]
        facets["cost_bounds"] = {"min": min(costs) if costs else 0, "max": max(costs) if costs else 36}
    else:
        facets["cost_bounds"] = {"min": 0, "max": 36}

    tree: dict[str, Counter] = {}
    for op in ops:
        tree.setdefault(op["profession"], Counter())[op["sub_profession"]] += 1
    facets["sub_profession_tree"] = [
        {"profession": p, "subs": [{"value": s, "count": c} for s, c in subs.most_common()]}
        for p, subs in tree.items()
    ]
    return facets


def get_operator_detail(conn: sqlite3.Connection, char_id: str) -> dict | None:
    row = conn.execute("SELECT * FROM operators WHERE char_id = ?", (char_id,)).fetchone()
    if row is None:
        return None
    op = _row_to_dict(row)

    det = conn.execute("SELECT * FROM operator_details WHERE char_id = ?", (char_id,)).fetchone()
    if det:
        op["talents"] = json.loads(det["talents_json"])
        op["skills"] = json.loads(det["skills_json"])
        op["modules"] = json.loads(det["modules_json"])
        op["profile_stories"] = json.loads(det["profile_stories_json"])
        op["cv"] = json.loads(det["cv_json"])
        op["default_illusts"] = json.loads(det["default_illusts_json"])
        op["skins"] = json.loads(det["skins_json"])

    op["story_appearances"] = [
        dict(r) for r in conn.execute(
            "SELECT story_type, chapter_id, chapter_name, stage_count FROM operator_story_appearances "
            "WHERE char_id = ? ORDER BY chapter_id", (char_id,)
        )
    ]

    # 同角色关联：升变形态共享 canonical id；异格与本体互相关联
    base = op["alter_base_char_id"] or char_id
    related = conn.execute(
        "SELECT char_id, code_name, rarity_num, profession, avatar_path, is_alter, is_class_change "
        "FROM operators WHERE char_id != ? AND (canonical_operator_id = ? OR alter_base_char_id = ? OR char_id = ?)",
        (char_id, op["canonical_operator_id"], base, base),
    ).fetchall()
    op["related"] = [_row_to_dict(r) for r in related]
    return op


def get_operator_voices(conn: sqlite3.Connection, char_id: str) -> list[dict]:
    return [
        dict(r) for r in conn.execute(
            "SELECT voice_id, voice_title, voice_text, unlock_type FROM operator_voices WHERE char_id = ? ORDER BY id",
            (char_id,),
        )
    ]


def search_voices(
    conn: sqlite3.Connection,
    q: str,
    char_id: str | None = None,
    limit: int = 30,
    offset: int = 0,
) -> dict:
    """台词全文检索。trigram 分词要求查询至少 3 个字符，更短时回退 LIKE。"""
    q = q.strip()
    if not q:
        return {"total": 0, "items": []}

    char_clause = " AND v.char_id = ?" if char_id else ""
    char_args = [char_id] if char_id else []

    if len(q) >= 3:
        phrase = 'voice_text : "' + q.replace('"', '""') + '"'
        base = f"FROM operator_voices_fts v WHERE operator_voices_fts MATCH ?{char_clause}"
        args = [phrase, *char_args]
        total = conn.execute(f"SELECT COUNT(*) {base}", args).fetchone()[0]
        rows = conn.execute(
            f"SELECT v.char_id, v.code_name, v.voice_title, "
            f"highlight(operator_voices_fts, 3, '\u0001', '\u0002') AS text {base} "
            f"ORDER BY rank LIMIT ? OFFSET ?",
            [*args, limit, offset],
        ).fetchall()
        items = [dict(r) for r in rows]
    else:
        like = "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        base = f"FROM operator_voices_fts v WHERE v.voice_text LIKE ? ESCAPE '\\'{char_clause}"
        args = [like, *char_args]
        total = conn.execute(f"SELECT COUNT(*) {base}", args).fetchone()[0]
        rows = conn.execute(
            f"SELECT v.char_id, v.code_name, v.voice_title, v.voice_text AS text {base} LIMIT ? OFFSET ?",
            [*args, limit, offset],
        ).fetchall()
        items = [dict(r) for r in rows]
        for it in items:
            it["text"] = it["text"].replace(q, f"\u0001{q}\u0002")

    avatars = {
        r["char_id"]: r["avatar_path"]
        for r in conn.execute("SELECT char_id, avatar_path FROM operators")
    }
    for it in items:
        it["avatar_path"] = avatars.get(it["char_id"])
    return {"total": total, "items": items}
