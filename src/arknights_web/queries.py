"""查询层（纯函数，接收连接，便于单测）。"""

from __future__ import annotations

import json
import sqlite3
from collections import Counter

from arknights_db.parse.voices import VOICE_LANG_LABELS, VOICE_LANG_ORDER, resolve_audio_folder
from arknights_db.paths import ILLUST_FOCUS_PATH, OPERATOR_NICKNAMES_PATH

_FOCUS_CACHE_KEY: tuple[int, int] | None = None
_FOCUS_CACHE_MAP: dict[str, dict[str, float]] = {}
_NICKNAME_CACHE_KEY: tuple[int, int] | None = None
_NICKNAME_CACHE_MAP: dict[str, list[str]] = {}
_LANG_ORDER_MAP = {code: idx for idx, code in enumerate(VOICE_LANG_ORDER)}


def _load_operator_nicknames() -> dict[str, list[str]]:
    """按文件 stat 热加载 overrides/operator_nicknames.json。"""
    global _NICKNAME_CACHE_KEY, _NICKNAME_CACHE_MAP
    if not OPERATOR_NICKNAMES_PATH.exists():
        _NICKNAME_CACHE_KEY = None
        _NICKNAME_CACHE_MAP = {}
        return _NICKNAME_CACHE_MAP

    st = OPERATOR_NICKNAMES_PATH.stat()
    key = (st.st_mtime_ns, st.st_size)
    if _NICKNAME_CACHE_KEY == key:
        return _NICKNAME_CACHE_MAP

    try:
        raw = json.loads(OPERATOR_NICKNAMES_PATH.read_text(encoding="utf-8"))
        nick_raw = raw.get("nicknames") or {}
        cleaned: dict[str, list[str]] = {}
        if isinstance(nick_raw, dict):
            for cid, names in nick_raw.items():
                if not isinstance(names, list):
                    continue
                vals = [str(n).strip() for n in names if str(n).strip()]
                if vals:
                    cleaned[str(cid)] = vals
        _NICKNAME_CACHE_MAP = cleaned
        _NICKNAME_CACHE_KEY = key
    except Exception:
        return _NICKNAME_CACHE_MAP
    return _NICKNAME_CACHE_MAP


def _merge_aliases(op: dict, nicknames_map: dict[str, list[str]]) -> None:
    extra = nicknames_map.get(op.get("char_id", ""))
    if not extra:
        return
    base = op.get("aliases") or []
    seen = set(base)
    seen.add(op.get("code_name"))
    seen.add(op.get("appellation"))
    merged = list(base)
    for n in extra:
        if n and n not in seen:
            seen.add(n)
            merged.append(n)
    op["aliases"] = merged


def _build_fallback_voice_packs(char_id: str, cv_map: dict[str, list[str]]) -> list[dict]:
    """兼容旧版未包含 voice_packs_json 列的数据库，基于 cv_json 构造默认语音包。"""
    if not cv_map:
        return []
    langs: list[dict] = []
    for lang_code, names in cv_map.items():
        if lang_code in ("CN_TOPOLECT", "ITA", "RUS", "GER", "FRE", "SPA"):
            lang_wk = f"{char_id}_{lang_code}"
        else:
            lang_wk = char_id
        langs.append(
            {
                "lang": lang_code,
                "label": VOICE_LANG_LABELS.get(lang_code, lang_code),
                "cv_names": names,
                "word_key": lang_wk,
                "text_word_key": lang_wk if lang_code == "CN_TOPOLECT" else char_id,
                "audio_folder": resolve_audio_folder(lang_code, None),
            }
        )
    langs.sort(key=lambda x: (_LANG_ORDER_MAP.get(x["lang"], 99), x["lang"]))
    return [
        {
            "word_key": char_id,
            "label": "默认语音",
            "is_default": True,
            "langs": langs,
        }
    ]


def _load_illust_focus() -> dict[str, dict[str, float]]:
    """按文件 stat 热加载 overrides/illust_focus.json，仅返回有效且在合理范围内的半身锚点。"""
    global _FOCUS_CACHE_KEY, _FOCUS_CACHE_MAP
    if not ILLUST_FOCUS_PATH.exists():
        _FOCUS_CACHE_KEY = None
        _FOCUS_CACHE_MAP = {}
        return _FOCUS_CACHE_MAP

    st = ILLUST_FOCUS_PATH.stat()
    key = (st.st_mtime_ns, st.st_size)
    if _FOCUS_CACHE_KEY == key:
        return _FOCUS_CACHE_MAP

    try:
        raw = json.loads(ILLUST_FOCUS_PATH.read_text(encoding="utf-8"))
        min_score = float(raw.get("min_score", 0.58))
        items = raw.get("items") or {}
        cleaned: dict[str, dict[str, float]] = {}
        for pid, entry in items.items():
            if not isinstance(entry, dict):
                continue
            if "score" in entry and float(entry["score"]) < min_score:
                continue
            try:
                x = float(entry["x"])
                y = float(entry["y"])
                w = float(entry["w"])
                h = float(entry["h"])
            except (KeyError, TypeError, ValueError):
                continue
            if not (0.02 <= w <= 1.25 and 0.04 <= h <= 1.25):
                continue
            item: dict[str, float] = {"x": x, "y": y, "w": w, "h": h}
            try:
                if "cy0" in entry and "cy1" in entry:
                    cy0 = float(entry["cy0"])
                    cy1 = float(entry["cy1"])
                    if 0.0 <= cy0 < cy1 <= 1.0:
                        item["cy0"] = cy0
                        item["cy1"] = cy1
            except (TypeError, ValueError):
                pass
            cleaned[pid] = item
        _FOCUS_CACHE_MAP = cleaned
        _FOCUS_CACHE_KEY = key
    except Exception:
        return _FOCUS_CACHE_MAP
    return _FOCUS_CACHE_MAP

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
    "damage_types_json", "anti_air_type", "module_count",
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
    nicknames = _load_operator_nicknames()
    items = [_row_to_dict(r) for r in rows]
    if nicknames:
        for it in items:
            _merge_aliases(it, nicknames)
    return items


def get_facets(conn: sqlite3.Connection) -> dict:
    """各维度取值与计数；多值字段（标签、获取方式）逐值计数。"""
    ops = list_operators_lite(conn)
    single = ["rarity_num", "profession", "position", "faction", "race", "birthplace",
              "gender", "is_infected", "arts_special_type", "acq_tier1", "skin_count",
              "anti_air_type", "limited_series", "release_activity_type", "max_pot_block", "module_count", *EXAM_FIELDS]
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
    _merge_aliases(op, _load_operator_nicknames())

    det = conn.execute("SELECT * FROM operator_details WHERE char_id = ?", (char_id,)).fetchone()
    if det:
        op["talents"] = json.loads(det["talents_json"])
        op["skills"] = json.loads(det["skills_json"])
        op["modules"] = json.loads(det["modules_json"])
        op["profile_stories"] = json.loads(det["profile_stories_json"])
        op["cv"] = json.loads(det["cv_json"])
        op["default_illusts"] = json.loads(det["default_illusts_json"])
        op["skins"] = json.loads(det["skins_json"])
        if "combat_data_json" in det.keys() and det["combat_data_json"]:
            op["combat"] = json.loads(det["combat_data_json"])
        if "voice_packs_json" in det.keys() and det["voice_packs_json"]:
            packs = json.loads(det["voice_packs_json"])
            op["voice_packs"] = packs if packs else _build_fallback_voice_packs(char_id, op["cv"])
        else:
            op["voice_packs"] = _build_fallback_voice_packs(char_id, op["cv"])
        focus_map = _load_illust_focus()
        if focus_map:
            for item in op["default_illusts"]:
                pid = item.get("portrait_id")
                if pid in focus_map:
                    item["focus"] = focus_map[pid]
            for item in op["skins"]:
                pid = item.get("portrait_id")
                if pid in focus_map:
                    item["focus"] = focus_map[pid]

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
    cols = {r[1] for r in conn.execute("PRAGMA table_info(operator_voices)").fetchall()}
    if "word_key" in cols:
        return [
            {
                "voice_id": r["voice_id"],
                "voice_title": r["voice_title"],
                "voice_text": r["voice_text"],
                "unlock_type": r["unlock_type"],
                "word_key": r["word_key"] or char_id,
            }
            for r in conn.execute(
                "SELECT voice_id, voice_title, voice_text, unlock_type, word_key FROM operator_voices WHERE char_id = ? ORDER BY id",
                (char_id,),
            )
        ]
    return [
        {**dict(r), "word_key": char_id}
        for r in conn.execute(
            "SELECT voice_id, voice_title, voice_text, unlock_type FROM operator_voices WHERE char_id = ? ORDER BY id",
            (char_id,),
        )
    ]


def list_voice_titles(conn: sqlite3.Connection) -> list[dict]:
    """统计全库各语音类型（voice_title）的去重干员数与台词行数。"""
    rows = conn.execute(
        """
        SELECT voice_title, COUNT(DISTINCT char_id) AS operator_count, COUNT(*) AS line_count
        FROM operator_voices
        WHERE voice_title != ''
        GROUP BY voice_title
        """
    ).fetchall()
    return [dict(r) for r in rows]


def _highlight_text(raw: str, q: str) -> str:
    if not q:
        return raw
    return raw.replace(q, f"\u0001{q}\u0002")


def _dedup_and_group_voices(
    raw_items: list[dict],
    q: str,
    avatars: dict[str, str | None],
) -> list[dict]:
    """
    先剔除 (char_id, voice_title, voice_text) 完全重复的行；
    同一干员同一 voice_title 下存在多条不同台词（如普通话 + 方言/时装变体）时，
    合并为单张结果卡片，额外变体放入 variants 供前端默认折叠展开。
    """
    grouped: list[dict] = []
    index_by_key: dict[tuple[str, str], int] = {}

    for row in raw_items:
        char_id = row["char_id"]
        voice_title = row["voice_title"]
        raw_text = row["raw_text"]
        key = (char_id, voice_title)

        if key not in index_by_key:
            idx = len(grouped)
            index_by_key[key] = idx
            grouped.append(
                {
                    "char_id": char_id,
                    "code_name": row["code_name"],
                    "voice_title": voice_title,
                    "text": _highlight_text(raw_text, q),
                    "avatar_path": avatars.get(char_id),
                    "_raw_texts": [raw_text],
                }
            )
        else:
            entry = grouped[index_by_key[key]]
            if raw_text in entry["_raw_texts"]:
                continue
            entry["_raw_texts"].append(raw_text)
            variants = entry.setdefault("variants", [])
            variants.append({"text": _highlight_text(raw_text, q)})

    for entry in grouped:
        entry.pop("_raw_texts", None)
    return grouped


def search_voices(
    conn: sqlite3.Connection,
    q: str = "",
    voice_titles: list[str] | None = None,
    char_id: str | None = None,
    limit: int = 30,
    offset: int = 0,
) -> dict:
    """
    台词检索与语音类型筛选：
    - 支持仅按 voice_title 筛选（如新年祝福 / 生日），也支持 q + voice_title 组合
    - trigram 分词要求查询至少 3 个字符，1–2 字自动回退精确子串匹配
    - 自动剔除完全重复台词，并将同一干员同标题的方言/时装变体合并为单卡
    """
    q = (q or "").strip()
    clean_titles = [t.strip() for t in (voice_titles or []) if t and t.strip()]
    if not q and not clean_titles and not char_id:
        return {"total": 0, "items": []}

    filters_sql: list[str] = []
    args: list[object] = []

    if char_id:
        filters_sql.append("v.char_id = ?")
        args.append(char_id)

    if clean_titles:
        placeholders = ",".join("?" for _ in clean_titles)
        filters_sql.append(f"v.voice_title IN ({placeholders})")
        args.extend(clean_titles)

    if q and len(q) >= 3:
        phrase = 'voice_text : "' + q.replace('"', '""') + '"'
        filters_sql.append("operator_voices_fts MATCH ?")
        args.append(phrase)
        where_sql = " WHERE " + " AND ".join(filters_sql)
        rows = conn.execute(
            f"SELECT v.char_id, v.code_name, v.voice_title, v.voice_text AS raw_text "
            f"FROM operator_voices_fts v{where_sql} ORDER BY rank, v.rowid",
            args,
        ).fetchall()
    elif q:
        like = "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        filters_sql.append("v.voice_text LIKE ? ESCAPE '\\'")
        args.append(like)
        where_sql = " WHERE " + " AND ".join(filters_sql)
        rows = conn.execute(
            f"SELECT v.char_id, v.code_name, v.voice_title, v.voice_text AS raw_text "
            f"FROM operator_voices_fts v{where_sql} ORDER BY v.rowid",
            args,
        ).fetchall()
    else:
        where_sql = (" WHERE " + " AND ".join(filters_sql)) if filters_sql else ""
        rows = conn.execute(
            f"SELECT v.char_id, v.code_name, v.voice_title, v.voice_text AS raw_text "
            f"FROM operator_voices_fts v{where_sql} ORDER BY v.rowid",
            args,
        ).fetchall()

    avatars = {
        r["char_id"]: r["avatar_path"]
        for r in conn.execute("SELECT char_id, avatar_path FROM operators")
    }
    merged = _dedup_and_group_voices([dict(r) for r in rows], q, avatars)
    total = len(merged)
    paged = merged[offset : offset + limit]

    # 仅针对当前分页结果回填 voice_id，支持前端「去听这句」精确定位
    if paged:
        target_chars = sorted({it["char_id"] for it in paged})
        placeholders = ",".join("?" for _ in target_chars)
        vid_rows = conn.execute(
            f"SELECT char_id, voice_title, voice_text, voice_id FROM operator_voices "
            f"WHERE char_id IN ({placeholders}) ORDER BY id ASC",
            target_chars,
        ).fetchall()
        exact_vid: dict[tuple[str, str, str], str] = {}
        fallback_vid: dict[tuple[str, str], str] = {}
        for vr in vid_rows:
            t_key = (vr["char_id"], vr["voice_title"])
            e_key = (vr["char_id"], vr["voice_title"], vr["voice_text"])
            exact_vid.setdefault(e_key, vr["voice_id"])
            fallback_vid.setdefault(t_key, vr["voice_id"])
        for it in paged:
            plain_text = it["text"].replace("\u0001", "").replace("\u0002", "")
            vid = exact_vid.get((it["char_id"], it["voice_title"], plain_text)) or fallback_vid.get(
                (it["char_id"], it["voice_title"])
            )
            if vid:
                it["voice_id"] = vid

    return {"total": total, "items": paged}
