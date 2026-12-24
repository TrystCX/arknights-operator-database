"""全剧情检索、前后上下文提取、条状阅读器与角色全剧情联动查询。"""

from __future__ import annotations

import json
import sqlite3
from collections import defaultdict

from arknights_db.paths import STORY_GROUP_ALIASES_PATH

DOCTOR_AVATAR_PATH = "avatars/doctor.avif"

_GROUP_ALIAS_CACHE_KEY: tuple[int, int] | None = None
_GROUP_ALIAS_CACHE_MAP: dict[str, list[str]] = {}


def _load_story_group_aliases() -> dict[str, list[str]]:
    """按文件 stat 热加载 overrides/story_group_aliases.json。"""
    global _GROUP_ALIAS_CACHE_KEY, _GROUP_ALIAS_CACHE_MAP
    if not STORY_GROUP_ALIASES_PATH.exists():
        _GROUP_ALIAS_CACHE_KEY = None
        _GROUP_ALIAS_CACHE_MAP = {}
        return _GROUP_ALIAS_CACHE_MAP

    st = STORY_GROUP_ALIASES_PATH.stat()
    key = (st.st_mtime_ns, st.st_size)
    if _GROUP_ALIAS_CACHE_KEY == key:
        return _GROUP_ALIAS_CACHE_MAP

    try:
        raw = json.loads(STORY_GROUP_ALIASES_PATH.read_text(encoding="utf-8"))
        ga = raw.get("group_aliases") or {}
        cleaned: dict[str, list[str]] = {}
        if isinstance(ga, dict):
            for gid, aliases in ga.items():
                if not isinstance(aliases, list):
                    continue
                vals = [str(a).strip() for a in aliases if str(a).strip()]
                if vals:
                    cleaned[str(gid)] = vals
        _GROUP_ALIAS_CACHE_MAP = cleaned
        _GROUP_ALIAS_CACHE_KEY = key
    except Exception:
        return _GROUP_ALIAS_CACHE_MAP
    return _GROUP_ALIAS_CACHE_MAP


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
    """返回剧情合集目录（支持按类型、合集名、别名及下属关卡编号/标题筛选）。"""
    clauses = []
    args: list = []
    if entry_type:
        clauses.append("entry_type = ?")
        args.append(entry_type)
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""

    groups = [
        dict(r)
        for r in story_conn.execute(
            f"SELECT group_id, group_name, entry_type, start_time, story_count "
            f"FROM story_groups {where} ORDER BY start_time DESC, group_id ASC",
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

    kw = (q or "").strip().lower()
    if not kw:
        out = groups[:200]
        for g in out:
            g["stories"] = stages_by_group.get(g["group_id"], [])
        return out

    aliases_map = _load_story_group_aliases()
    matched: list[dict] = []
    for g in groups:
        gid = g["group_id"]
        gname = g["group_name"]
        g_aliases = aliases_map.get(gid) or []
        stories = stages_by_group.get(gid, [])

        hit_alias = next((a for a in g_aliases if kw in a.lower()), None)
        hit_name = kw in gname.lower()
        hit_stage = any(
            kw in (st.get("story_code") or "").lower()
            or kw in (st.get("story_name") or "").lower()
            or kw in f"{st.get('story_code') or ''} {st.get('story_name') or ''}".lower()
            for st in stories
        )
        if hit_name or hit_alias or hit_stage:
            item = dict(g)
            item["stories"] = stories
            if hit_alias and not hit_name:
                item["matched_alias"] = hit_alias
            matched.append(item)
            if len(matched) >= 200:
                break
    return matched


def _mark_keyword(text: str, kw: str) -> str:
    if not kw or not text:
        return text
    return text.replace(kw, f"\u0001{kw}\u0002")


def _match_story_groups_and_stages(
    story_conn: sqlite3.Connection,
    q: str,
    entry_type: str | None = None,
    person_filter: str | None = None,
) -> tuple[list[dict], list[dict]]:
    """检索剧情合集标题/别名与单场关卡代号/标题（供全局综合检索展示）。"""
    kw = q.strip().lower()
    if not kw:
        return [], []

    aliases_map = _load_story_group_aliases()
    group_clauses: list[str] = []
    group_args: list = []
    if entry_type:
        group_clauses.append("g.entry_type = ?")
        group_args.append(entry_type)
    if person_filter:
        group_clauses.append(
            "EXISTS (SELECT 1 FROM story_character_appearances a WHERE a.group_id = g.group_id AND a.person_id = ?)"
        )
        group_args.append(person_filter)
    g_where = f"WHERE {' AND '.join(group_clauses)}" if group_clauses else ""

    all_groups = story_conn.execute(
        f"SELECT g.group_id, g.group_name, g.entry_type, g.start_time, g.story_count "
        f"FROM story_groups g {g_where} ORDER BY g.start_time DESC, g.group_id ASC",
        group_args,
    ).fetchall()

    scored_groups: list[tuple[int, dict]] = []
    for gr in all_groups:
        gid = gr["group_id"]
        gname = gr["group_name"]
        gname_low = gname.lower()
        g_aliases = aliases_map.get(gid) or []
        score = 0
        matched_alias: str | None = None

        if gname_low == kw:
            score = 100
        elif gname_low.startswith(kw):
            score = 85
        elif kw in gname_low:
            score = 70

        for alias in g_aliases:
            al_low = alias.lower()
            cand_score = 95 if al_low == kw else (80 if al_low.startswith(kw) else (60 if kw in al_low else 0))
            if cand_score > score:
                score = cand_score
                matched_alias = alias
            elif cand_score > 0 and matched_alias is None and score <= 70:
                matched_alias = alias

        if score > 0:
            scored_groups.append(
                (
                    score,
                    {
                        "group_id": gid,
                        "group_name": gname,
                        "entry_type": gr["entry_type"],
                        "start_time": gr["start_time"],
                        "story_count": gr["story_count"],
                        "matched_alias": matched_alias,
                    },
                )
            )

    scored_groups.sort(key=lambda x: (-x[0], -x[1]["start_time"], x[1]["group_id"]))
    matched_groups = [x[1] for x in scored_groups[:12]]
    if matched_groups:
        mgids = [g["group_id"] for g in matched_groups]
        ph = ",".join("?" for _ in mgids)
        stages_map: dict[str, list[dict]] = defaultdict(list)
        for sr in story_conn.execute(
            f"SELECT story_id, group_id, story_code, story_name, avg_tag, line_count "
            f"FROM stories WHERE group_id IN ({ph}) ORDER BY sort_order ASC",
            mgids,
        ):
            stages_map[sr["group_id"]].append(
                {
                    "story_id": sr["story_id"],
                    "story_code": sr["story_code"],
                    "story_name": sr["story_name"],
                    "avg_tag": sr["avg_tag"],
                    "line_count": sr["line_count"],
                }
            )
        for g in matched_groups:
            g["stories"] = stages_map.get(g["group_id"], [])

    # 单场关卡代号 / 标题匹配
    st_clauses: list[str] = []
    st_args: list = []
    if entry_type:
        st_clauses.append("s.entry_type = ?")
        st_args.append(entry_type)
    if person_filter:
        st_clauses.append(
            "EXISTS (SELECT 1 FROM story_character_appearances a WHERE a.story_id = s.story_id AND a.person_id = ?)"
        )
        st_args.append(person_filter)
    st_where = f"WHERE {' AND '.join(st_clauses)}" if st_clauses else ""

    all_stages = story_conn.execute(
        f"SELECT s.story_id, s.group_id, s.group_name, s.entry_type, s.story_code, s.story_name, s.avg_tag, s.line_count "
        f"FROM stories s {st_where}",
        st_args,
    ).fetchall()

    scored_stages: list[tuple[int, dict]] = []
    for sr in all_stages:
        code = sr["story_code"] or ""
        name = sr["story_name"] or ""
        avg_tag = sr["avg_tag"] or ""
        code_low = code.lower()
        name_low = name.lower()
        combo_low = f"{code_low} {name_low}".strip()

        score = 0
        match_source = "title"
        if code_low and code_low == kw:
            score = 100
            match_source = "code"
        elif code_low and code_low.startswith(kw):
            score = 88
            match_source = "code"
        elif name_low and name_low == kw:
            score = 92
            match_source = "title"
        elif name_low and name_low.startswith(kw):
            score = 78
            match_source = "title"
        elif code_low and kw in code_low:
            score = 72
            match_source = "code"
        elif name_low and kw in name_low:
            score = 65
            match_source = "title"
        elif kw in combo_low or (avg_tag and kw in avg_tag.lower()):
            score = 50
            match_source = "title"

        if score > 0:
            scored_stages.append(
                (
                    score,
                    {
                        "story_id": sr["story_id"],
                        "group_id": sr["group_id"],
                        "group_name": sr["group_name"],
                        "entry_type": sr["entry_type"],
                        "story_code": code,
                        "story_name": name,
                        "avg_tag": avg_tag,
                        "line_count": sr["line_count"],
                        "match_source": match_source,
                    },
                )
            )

    scored_stages.sort(key=lambda x: (-x[0], x[1]["story_code"], x[1]["story_id"]))
    matched_stories = [x[1] for x in scored_stages[:20]]
    return matched_groups, matched_stories


def search_stories(
    story_conn: sqlite3.Connection,
    op_conn: sqlite3.Connection,
    q: str,
    entry_type: str | None = None,
    char_id: str | None = None,
    limit: int = 20,
    offset: int = 0,
) -> dict:
    """全剧情综合检索：覆盖合集标题/别名、关卡代号/标题、说话人与对话/旁白正文。"""
    q = q.strip()
    if not q:
        return {"total": 0, "items": [], "matched_groups": [], "matched_stories": []}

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

    matched_groups: list[dict] = []
    matched_stories: list[dict] = []
    if offset == 0:
        matched_groups, matched_stories = _match_story_groups_and_stages(
            story_conn,
            q,
            entry_type=entry_type,
            person_filter=person_filter,
        )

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
        escaped_q = q.replace('"', '""')
        phrase = f'(text : "{escaped_q}" OR speaker : "{escaped_q}")'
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
            f"WHERE (l.text LIKE ? ESCAPE '\\' OR COALESCE(l.speaker, '') LIKE ? ESCAPE '\\'){extra_sql}"
        )
        base_args = [like, like, *extra_args]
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
                    "speaker": _mark_keyword(c["speaker"], q) if (is_hit and c["speaker"]) else c["speaker"],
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

    return {
        "total": total,
        "items": items,
        "matched_groups": matched_groups,
        "matched_stories": matched_stories,
    }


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
