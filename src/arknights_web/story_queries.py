"""全剧情检索、前后上下文提取、条状阅读器与角色全剧情联动查询。"""

from __future__ import annotations

import sqlite3
from collections import defaultdict

DOCTOR_AVATAR_PATH = "avatars/doctor.avif"


def _resolve_avatar_path(line_type: str, speaker: str | None, pinfo: dict | None) -> str | None:
    """解析单行剧情发言头像：优先干员头像，其次为博士对话与博士选项配固定兜帽头像。"""
    if pinfo:
        return pinfo["avatar_path"]
    if line_type == "decision" or (speaker or "").strip() == "博士":
        return DOCTOR_AVATAR_PATH
    return None


def _load_person_lookup(op_conn: sqlite3.Connection) -> dict[str, dict]:
    """构建 person_id -> {char_id, code_name, avatar_path, rarity_num} 映射，优先本体记录。"""
    rows = op_conn.execute(
        "SELECT char_id, canonical_operator_id, alter_base_char_id, code_name, avatar_path, rarity_num, is_alter, is_class_change "
        "FROM operators ORDER BY is_alter ASC, is_class_change ASC, cn_release_date ASC"
    ).fetchall()
    lookup: dict[str, dict] = {}
    for r in rows:
        pid = r["alter_base_char_id"] or r["canonical_operator_id"]
        if pid not in lookup:
            lookup[pid] = {
                "person_id": pid,
                "char_id": r["char_id"],
                "code_name": r["code_name"],
                "avatar_path": r["avatar_path"],
                "rarity_num": r["rarity_num"],
            }
    return lookup


def get_stories_meta(story_conn: sqlite3.Connection) -> dict:
    stories_cnt = story_conn.execute("SELECT COUNT(*) FROM stories").fetchone()[0]
    lines_cnt = story_conn.execute("SELECT COUNT(*) FROM story_lines").fetchone()[0]
    groups_cnt = story_conn.execute("SELECT COUNT(*) FROM story_groups").fetchone()[0]
    by_type = {
        r["entry_type"]: r["cnt"]
        for r in story_conn.execute("SELECT entry_type, COUNT(*) AS cnt FROM stories GROUP BY entry_type")
    }
    return {
        "total_groups": groups_cnt,
        "total_stories": stories_cnt,
        "total_lines": lines_cnt,
        "by_type": by_type,
    }


def list_story_groups(
    story_conn: sqlite3.Connection,
    entry_type: str | None = None,
    q: str | None = None,
) -> list[dict]:
    """返回剧情合集目录（按类型与时间排序）及其下属场次摘要。"""
    clauses = []
    args: list = []
    if entry_type:
        clauses.append("entry_type = ?")
        args.append(entry_type)
    if q and q.strip():
        clauses.append("group_name LIKE ?")
        args.append(f"%{q.strip()}%")
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""

    groups = [
        dict(r)
        for r in story_conn.execute(
            f"SELECT group_id, group_name, entry_type, start_time, story_count "
            f"FROM story_groups {where} ORDER BY start_time DESC, group_id ASC LIMIT 200",
            args,
        )
    ]
    if not groups:
        return []

    gids = [g["group_id"] for g in groups]
    placeholders = ",".join(["?"] * len(gids))
    stages_by_group: dict[str, list[dict]] = defaultdict(list)
    for r in story_conn.execute(
        f"SELECT story_id, group_id, story_code, story_name, avg_tag, line_count "
        f"FROM stories WHERE group_id IN ({placeholders}) ORDER BY sort_order ASC",
        gids,
    ):
        stages_by_group[r["group_id"]].append(dict(r))

    for g in groups:
        g["stories"] = stages_by_group.get(g["group_id"], [])
    return groups


def _mark_keyword(text: str, kw: str) -> str:
    if not kw:
        return text
    return text.replace(kw, f"\u0001{kw}\u0002")


def search_stories(
    story_conn: sqlite3.Connection,
    op_conn: sqlite3.Connection,
    q: str,
    entry_type: str | None = None,
    char_id: str | None = None,
    limit: int = 20,
    offset: int = 0,
) -> dict:
    """全剧情关键词检索：返回命中行及前后各 2 条上下文对话、所属章节/活动与说话人头像。"""
    q = q.strip()
    if not q:
        return {"total": 0, "items": []}

    # 将筛选的 char_id 归一化为角色本体 person_id（确保异格/本体同人检索）
    person_filter: str | None = None
    if char_id:
        row = op_conn.execute(
            "SELECT canonical_operator_id, alter_base_char_id FROM operators WHERE char_id = ?",
            (char_id,),
        ).fetchone()
        if row:
            person_filter = row["alter_base_char_id"] or row["canonical_operator_id"]
        else:
            person_filter = char_id

    extra_clauses: list[str] = []
    extra_args: list = []
    if entry_type:
        extra_clauses.append("s.entry_type = ?")
        extra_args.append(entry_type)
    if person_filter:
        extra_clauses.append("l.person_id = ?")
        extra_args.append(person_filter)
    extra_sql = (" AND " + " AND ".join(extra_clauses)) if extra_clauses else ""

    if len(q) >= 3:
        phrase = 'text : "' + q.replace('"', '""') + '"'
        from_sql = (
            "FROM story_lines_fts f "
            "JOIN story_lines l ON l.story_id = f.story_id AND l.line_no = f.line_no "
            "JOIN stories s ON s.story_id = l.story_id "
            f"WHERE story_lines_fts MATCH ?{extra_sql}"
        )
        base_args = [phrase, *extra_args]
        total = story_conn.execute(f"SELECT COUNT(*) {from_sql}", base_args).fetchone()[0]
        hits = story_conn.execute(
            f"SELECT l.story_id, l.line_no, l.line_type, l.speaker, l.person_id, l.text, "
            f"s.group_id, s.group_name, s.entry_type, s.story_code, s.story_name, s.avg_tag "
            f"{from_sql} ORDER BY f.rank LIMIT ? OFFSET ?",
            [*base_args, limit, offset],
        ).fetchall()
    else:
        like = "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        from_sql = (
            "FROM story_lines l "
            "JOIN stories s ON s.story_id = l.story_id "
            f"WHERE l.text LIKE ? ESCAPE '\\'{extra_sql}"
        )
        base_args = [like, *extra_args]
        total = story_conn.execute(f"SELECT COUNT(*) {from_sql}", base_args).fetchone()[0]
        hits = story_conn.execute(
            f"SELECT l.story_id, l.line_no, l.line_type, l.speaker, l.person_id, l.text, "
            f"s.group_id, s.group_name, s.entry_type, s.story_code, s.story_name, s.avg_tag "
            f"{from_sql} LIMIT ? OFFSET ?",
            [*base_args, limit, offset],
        ).fetchall()

    person_lookup = _load_person_lookup(op_conn)
    items: list[dict] = []

    for h in hits:
        sid = h["story_id"]
        ln = h["line_no"]
        ctx_rows = story_conn.execute(
            "SELECT line_no, line_type, speaker, person_id, text "
            "FROM story_lines WHERE story_id = ? AND line_no BETWEEN ? AND ? ORDER BY line_no ASC",
            (sid, max(1, ln - 2), ln + 2),
        ).fetchall()

        context = []
        for c in ctx_rows:
            pinfo = person_lookup.get(c["person_id"]) if c["person_id"] else None
            is_hit = c["line_no"] == ln
            context.append(
                {
                    "line_no": c["line_no"],
                    "line_type": c["line_type"],
                    "speaker": c["speaker"],
                    "person_id": c["person_id"],
                    "char_id": pinfo["char_id"] if pinfo else None,
                    "code_name": pinfo["code_name"] if pinfo else None,
                    "avatar_path": _resolve_avatar_path(c["line_type"], c["speaker"], pinfo),
                    "text": _mark_keyword(c["text"], q) if is_hit else c["text"],
                    "is_hit": is_hit,
                }
            )

        items.append(
            {
                "story_id": sid,
                "line_no": ln,
                "group_id": h["group_id"],
                "group_name": h["group_name"],
                "entry_type": h["entry_type"],
                "story_code": h["story_code"],
                "story_name": h["story_name"],
                "avg_tag": h["avg_tag"],
                "context": context,
            }
        )

    return {"total": total, "items": items}


def get_story_reader(
    story_conn: sqlite3.Connection,
    op_conn: sqlite3.Connection,
    story_id: str,
) -> dict | None:
    """获取单场剧情完整条状文本、上下场切换链接与出场干员列表。"""
    story = story_conn.execute("SELECT * FROM stories WHERE story_id = ?", (story_id,)).fetchone()
    if story is None:
        return None
    sdict = dict(story)

    # 同组上一场/下一场导航
    siblings = [
        dict(r)
        for r in story_conn.execute(
            "SELECT story_id, story_code, story_name, avg_tag FROM stories WHERE group_id = ? ORDER BY sort_order ASC",
            (sdict["group_id"],),
        )
    ]
    prev_story = None
    next_story = None
    for idx, sib in enumerate(siblings):
        if sib["story_id"] == story_id:
            if idx > 0:
                prev_story = siblings[idx - 1]
            if idx + 1 < len(siblings):
                next_story = siblings[idx + 1]
            break

    person_lookup = _load_person_lookup(op_conn)

    lines = []
    for r in story_conn.execute(
        "SELECT line_no, line_type, speaker, person_id, text FROM story_lines WHERE story_id = ? ORDER BY line_no ASC",
        (story_id,),
    ):
        pinfo = person_lookup.get(r["person_id"]) if r["person_id"] else None
        lines.append(
            {
                "line_no": r["line_no"],
                "line_type": r["line_type"],
                "speaker": r["speaker"],
                "person_id": r["person_id"],
                "char_id": pinfo["char_id"] if pinfo else None,
                "code_name": pinfo["code_name"] if pinfo else None,
                "avatar_path": _resolve_avatar_path(r["line_type"], r["speaker"], pinfo),
                "text": r["text"],
            }
        )

    cast = []
    for r in story_conn.execute(
        "SELECT person_id, line_count, has_sprite FROM story_character_appearances "
        "WHERE story_id = ? ORDER BY line_count DESC",
        (story_id,),
    ):
        pinfo = person_lookup.get(r["person_id"])
        if pinfo:
            cast.append(
                {
                    **pinfo,
                    "line_count": r["line_count"],
                    "has_sprite": bool(r["has_sprite"]),
                }
            )

    return {
        **sdict,
        "prev_story": prev_story,
        "next_story": next_story,
        "cast": cast,
        "lines": lines,
    }


def get_operator_all_stories(
    story_conn: sqlite3.Connection,
    op_conn: sqlite3.Connection,
    char_id: str,
) -> list[dict]:
    """按角色本人 person_id（本体+异格+升变统一）汇总该干员在全部剧情中的登场记录。"""
    row = op_conn.execute(
        "SELECT canonical_operator_id, alter_base_char_id FROM operators WHERE char_id = ?",
        (char_id,),
    ).fetchone()
    if row is None:
        return []
    person_id = row["alter_base_char_id"] or row["canonical_operator_id"]

    rows = story_conn.execute(
        "SELECT a.group_id, a.group_name, a.entry_type, a.story_id, a.line_count, a.has_sprite, "
        "s.story_code, s.story_name, s.avg_tag, s.sort_order, g.start_time "
        "FROM story_character_appearances a "
        "JOIN stories s ON s.story_id = a.story_id "
        "JOIN story_groups g ON g.group_id = a.group_id "
        "WHERE a.person_id = ? "
        "ORDER BY g.start_time ASC, s.sort_order ASC",
        (person_id,),
    ).fetchall()

    grouped: dict[str, dict] = {}
    for r in rows:
        gid = r["group_id"]
        if gid not in grouped:
            grouped[gid] = {
                "group_id": gid,
                "group_name": r["group_name"],
                "entry_type": r["entry_type"],
                "start_time": r["start_time"],
                "total_lines": 0,
                "stories": [],
            }
        grouped[gid]["total_lines"] += r["line_count"]
        grouped[gid]["stories"].append(
            {
                "story_id": r["story_id"],
                "story_code": r["story_code"],
                "story_name": r["story_name"],
                "avg_tag": r["avg_tag"],
                "line_count": r["line_count"],
                "has_sprite": bool(r["has_sprite"]),
            }
        )

    return list(grouped.values())
