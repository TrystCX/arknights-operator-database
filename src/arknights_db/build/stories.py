"""全量剧情（主线/SideStory/故事集/干员密录）结构化解析与独立 SQLite 构建。"""

from __future__ import annotations

import re
import sqlite3
from collections import Counter, defaultdict
from pathlib import Path

from arknights_db.parse.core import strip_rich_text
from arknights_db.parse.filters import collect_regular_characters, load_excel_json
from arknights_db.parse.story import (
    ATTR_RE,
    CHARACTER_LINE_RE,
    SPEAKER_RE,
    StoryIdentityResolution,
    direct_match_sprite,
    normalize_sprite_base,
    resolve_story_identities,
)
from arknights_db.paths import DIST_DIR, GAMEDATA_STORY_DIR, STORIES_DB_PATH

DECISION_RE = re.compile(r'\[Decision\([^\]]*options="([^"]+)"', re.IGNORECASE)
SUBTITLE_RE = re.compile(r'\[(?:Subtitle|Sticker)\([^\]]*text="([^"]+)"', re.IGNORECASE)

ENTRY_TYPE_MAP = {
    "MAINLINE": "main",
    "ACTIVITY": "ss",
    "MINI_ACTIVITY": "mini",
    "NONE": "memory",
}

STORY_TYPE_LABEL_MAP = {
    "main": "主线剧情",
    "ss": "SideStory",
    "mini": "故事集",
    "memory": "干员密录",
}
STORY_TYPE_ORDER = ("主线剧情", "SideStory", "故事集", "干员密录")

STORIES_SCHEMA_SQL = """
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;

CREATE TABLE story_groups (
    group_id TEXT PRIMARY KEY,
    group_name TEXT NOT NULL,
    entry_type TEXT NOT NULL,
    start_time INTEGER NOT NULL,
    story_count INTEGER NOT NULL
);
CREATE INDEX idx_groups_type ON story_groups(entry_type, start_time);

CREATE TABLE stories (
    story_id TEXT PRIMARY KEY,
    group_id TEXT NOT NULL REFERENCES story_groups(group_id),
    group_name TEXT NOT NULL,
    entry_type TEXT NOT NULL,
    story_code TEXT,
    story_name TEXT NOT NULL,
    avg_tag TEXT,
    sort_order INTEGER NOT NULL,
    line_count INTEGER NOT NULL
);
CREATE INDEX idx_stories_group ON stories(group_id, sort_order);
CREATE INDEX idx_stories_type ON stories(entry_type);

CREATE TABLE story_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    story_id TEXT NOT NULL REFERENCES stories(story_id),
    line_no INTEGER NOT NULL,
    line_type TEXT NOT NULL,
    speaker TEXT,
    person_id TEXT,
    text TEXT NOT NULL
);
CREATE INDEX idx_lines_story_no ON story_lines(story_id, line_no);

CREATE VIRTUAL TABLE story_lines_fts USING fts5(
    story_id UNINDEXED,
    line_no UNINDEXED,
    speaker,
    text,
    tokenize='trigram'
);

CREATE TABLE story_character_appearances (
    person_id TEXT NOT NULL,
    story_id TEXT NOT NULL REFERENCES stories(story_id),
    group_id TEXT NOT NULL,
    group_name TEXT NOT NULL,
    entry_type TEXT NOT NULL,
    line_count INTEGER NOT NULL,
    has_sprite INTEGER NOT NULL,
    PRIMARY KEY (person_id, story_id)
);
CREATE INDEX idx_app_person ON story_character_appearances(person_id, entry_type);
CREATE INDEX idx_app_story ON story_character_appearances(story_id);
"""


def parse_story_lines_and_cast(
    script_text: str,
    name_to_person: dict[str, str],
    speaker_aliases: dict[str, str],
    sprite_aliases: dict[str, str],
    char_to_person: dict[str, str],
    npc_aliases: dict[str, str],
    blocked_sprites: set[str] | None = None,
) -> tuple[list[dict], dict[str, tuple[int, bool]]]:
    """
    将单场剧情脚本解析为条状阅读行列表，以及角色出场统计 {person_id: (发言行数, 是否立绘命中)}。
    """
    lines_out: list[dict] = []
    sprite_persons: set[str] = set()
    speaker_counts: Counter[str] = Counter()
    line_no = 0
    blocked_sp = blocked_sprites or set()

    for raw_line in script_text.splitlines():
        s = raw_line.strip()
        if not s or s.startswith("//"):
            continue

        if CHARACTER_LINE_RE.match(s):
            for _, v1, v2 in ATTR_RE.findall(s):
                val = v1 if v1 != "" else v2
                if "_" not in val and val.lower() not in npc_aliases:
                    continue
                spb = normalize_sprite_base(val)
                if not spb or spb in blocked_sp:
                    continue
                if spb in npc_aliases:
                    sprite_persons.add(npc_aliases[spb])
                    continue
                pid = direct_match_sprite(spb, char_to_person, sprite_aliases, blocked_sprites=blocked_sp)
                if pid:
                    sprite_persons.add(char_to_person.get(pid, pid))
            continue

        # 对话行：[name="..."] 台词内容
        m_spk = SPEAKER_RE.match(s)
        if m_spk:
            speaker = m_spk.group(1).strip()
            body = strip_rich_text(s[m_spk.end():])
            if body:
                pid = speaker_aliases.get(speaker) or name_to_person.get(speaker)
                if pid:
                    pid = char_to_person.get(pid, pid)
                    speaker_counts[pid] += 1
                line_no += 1
                lines_out.append(
                    {
                        "line_no": line_no,
                        "line_type": "dialogue",
                        "speaker": speaker,
                        "person_id": pid,
                        "text": body,
                    }
                )
            continue

        # 博士选项分支
        m_dec = DECISION_RE.match(s)
        if m_dec:
            opts = [strip_rich_text(o) for o in m_dec.group(1).split(";") if o.strip()]
            if opts:
                line_no += 1
                lines_out.append(
                    {
                        "line_no": line_no,
                        "line_type": "decision",
                        "speaker": "博士（选项）",
                        "person_id": None,
                        "text": " / ".join(opts),
                    }
                )
            continue

        # 字幕/贴纸演出文本
        m_sub = SUBTITLE_RE.match(s)
        if m_sub:
            body = strip_rich_text(m_sub.group(1))
            if body:
                line_no += 1
                lines_out.append(
                    {
                        "line_no": line_no,
                        "line_type": "subtitle",
                        "speaker": None,
                        "person_id": None,
                        "text": body,
                    }
                )
            continue

        # 跳过其余方括号控制指令
        if s.startswith("["):
            continue

        # 纯旁白叙述行
        body = strip_rich_text(s)
        if body:
            line_no += 1
            lines_out.append(
                {
                    "line_no": line_no,
                    "line_type": "narration",
                    "speaker": None,
                    "person_id": None,
                    "text": body,
                }
            )

    # 汇总出场角色（凡有有效发言 OR 本场出现本人专属高置信度立绘）
    valid_persons = set(char_to_person.values())
    cast: dict[str, tuple[int, bool]] = {}
    for pid in (set(speaker_counts.keys()) | sprite_persons):
        if pid not in valid_persons:
            continue
        cnt = speaker_counts.get(pid, 0)
        has_sp = pid in sprite_persons
        if cnt > 0 or has_sp:
            cast[pid] = (cnt, has_sp)

    return lines_out, cast


def build_stories_database(
    out_path: Path | None = None,
    resolution: StoryIdentityResolution | None = None,
) -> dict[str, int]:
    """解析全量剧情文本并原子构建独立 dist/arknights_stories.sqlite。"""
    story_review_table = load_excel_json("story_review_table.json")
    if resolution is None:
        char_table = load_excel_json("character_table.json")
        patch_table = load_excel_json("char_patch_table.json")
        char_meta = load_excel_json("char_meta_table.json")
        handbook_table = load_excel_json("handbook_info_table.json")
        regular_chars = collect_regular_characters(char_table, patch_table, char_meta)
        resolution = resolve_story_identities(
            regular_chars,
            story_review_table=story_review_table,
            handbook_table=handbook_table,
        )

    speaker_to_person = resolution.speaker_to_person
    sprite_to_person = resolution.sprite_to_person
    char_to_person = resolution.char_to_person
    blocked_sprites = resolution.blocked_sprites

    # 收集 story_review_table 中全部可用剧情文件
    stage_records: list[tuple[dict, Path, str]] = []
    group_meta: dict[str, dict] = {}

    for group_id, ginfo in story_review_table.items():
        et_raw = ginfo.get("entryType", "NONE")
        entry_type = ENTRY_TYPE_MAP.get(et_raw, "memory")
        group_name = (ginfo.get("name") or group_id).strip()
        start_time = int(ginfo.get("startTime") or 0)
        unlocks = ginfo.get("infoUnlockDatas") or []

        valid_in_group = 0
        for idx, st in enumerate(unlocks):
            rel = (st.get("storyTxt") or "").replace("\\", "/").strip("/")
            if not rel:
                continue
            txt_path = GAMEDATA_STORY_DIR / f"{rel}.txt"
            if not txt_path.exists():
                continue
            valid_in_group += 1
            text = txt_path.read_text(encoding="utf-8", errors="replace")
            stage_records.append(
                (
                    {
                        "story_id": rel,
                        "group_id": group_id,
                        "group_name": group_name,
                        "entry_type": entry_type,
                        "story_code": (st.get("storyCode") or "").strip(),
                        "story_name": (st.get("storyName") or group_name).strip(),
                        "avg_tag": (st.get("avgTag") or "").strip(),
                        "sort_order": idx,
                    },
                    txt_path,
                    text,
                )
            )

        if valid_in_group > 0:
            group_meta[group_id] = {
                "group_id": group_id,
                "group_name": group_name,
                "entry_type": entry_type,
                "start_time": start_time,
                "story_count": valid_in_group,
            }

    print(
        f"[stories] 已读取 {len(stage_records)} 场剧情文本，"
        f"映射规则={len(speaker_to_person)} 说话人 / {len(sprite_to_person)} 立绘，正在写入独立 SQLite..."
    )

    DIST_DIR.mkdir(parents=True, exist_ok=True)
    target = out_path or STORIES_DB_PATH
    tmp_path = target.with_suffix(".sqlite.tmp")
    if tmp_path.exists():
        tmp_path.unlink()

    total_lines = 0
    total_apps = 0
    seen_story_ids: set[str] = set()

    conn = sqlite3.connect(str(tmp_path))
    try:
        conn.executescript(STORIES_SCHEMA_SQL)
        conn.executemany(
            "INSERT INTO story_groups (group_id, group_name, entry_type, start_time, story_count) VALUES (?, ?, ?, ?, ?)",
            [
                (g["group_id"], g["group_name"], g["entry_type"], g["start_time"], g["story_count"])
                for g in group_meta.values()
            ],
        )

        story_rows = []
        line_rows = []
        fts_rows = []
        app_rows = []
        person_types: dict[str, set[str]] = defaultdict(set)
        person_groups: dict[str, dict[str, tuple[int, str]]] = defaultdict(dict)

        for meta, _, text in stage_records:
            sid = meta["story_id"]
            if sid in seen_story_ids:
                continue
            seen_story_ids.add(sid)

            parsed_lines, cast = parse_story_lines_and_cast(
                text,
                speaker_to_person,
                {},
                sprite_to_person,
                char_to_person,
                sprite_to_person,
                blocked_sprites=blocked_sprites,
            )
            story_rows.append(
                (
                    sid,
                    meta["group_id"],
                    meta["group_name"],
                    meta["entry_type"],
                    meta["story_code"],
                    meta["story_name"],
                    meta["avg_tag"],
                    meta["sort_order"],
                    len(parsed_lines),
                )
            )
            for ln in parsed_lines:
                line_rows.append((sid, ln["line_no"], ln["line_type"], ln["speaker"], ln["person_id"], ln["text"]))
                fts_rows.append((sid, ln["line_no"], ln["speaker"] or "", ln["text"]))

            et = meta["entry_type"]
            gid = meta["group_id"]
            gname = meta["group_name"]
            gstart = group_meta.get(gid, {}).get("start_time", 0)
            for pid, (cnt, has_sp) in cast.items():
                app_rows.append(
                    (pid, sid, gid, gname, et, cnt, int(has_sp))
                )
                if has_sp:
                    label = STORY_TYPE_LABEL_MAP.get(et)
                    if label:
                        person_types[pid].add(label)
                    if et in ("main", "ss", "mini"):
                        person_groups[pid][gid] = (gstart, gname)

        conn.executemany(
            "INSERT INTO stories (story_id, group_id, group_name, entry_type, story_code, story_name, avg_tag, sort_order, line_count) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            story_rows,
        )
        conn.executemany(
            "INSERT INTO story_lines (story_id, line_no, line_type, speaker, person_id, text) VALUES (?, ?, ?, ?, ?, ?)",
            line_rows,
        )
        conn.executemany(
            "INSERT INTO story_lines_fts (story_id, line_no, speaker, text) VALUES (?, ?, ?, ?)",
            fts_rows,
        )
        conn.executemany(
            "INSERT INTO story_character_appearances (person_id, story_id, group_id, group_name, entry_type, line_count, has_sprite) "
            "VALUES (?, ?, ?, ?, ?, ?, ?)",
            app_rows,
        )
        conn.commit()
        total_lines = len(line_rows)
        total_apps = len(app_rows)
    finally:
        conn.close()

    if target.exists():
        target.unlink()
    tmp_path.replace(target)

    appearances_by_person: dict[str, dict] = {}
    all_pids = set(person_types.keys()) | set(person_groups.keys())
    for pid in all_pids:
        types = [t for t in STORY_TYPE_ORDER if t in person_types.get(pid, set())]
        sorted_groups = sorted(person_groups.get(pid, {}).values(), key=lambda x: (x[0], x[1]))
        group_names = list(dict.fromkeys(g[1] for g in sorted_groups))
        appearances_by_person[pid] = {
            "story_types": types,
            "story_groups": group_names,
        }

    print(
        f"[stories] 独立剧情库已输出: {target} "
        f"({len(seen_story_ids)} 场剧情 / {total_lines} 条剧情行 / {total_apps} 条角色登场记录)"
    )
    return {
        "groups": len(group_meta),
        "stories": len(seen_story_ids),
        "lines": total_lines,
        "appearances": total_apps,
        "appearances_by_person": appearances_by_person,
    }
