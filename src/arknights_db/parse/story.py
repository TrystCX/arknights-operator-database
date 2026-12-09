"""主线剧情严格登场（同脚本立绘+对话双校验，含 avg_npc 自动推断与异格同人合并）。"""

from __future__ import annotations

import json
import re
from collections import Counter, defaultdict
from pathlib import Path

from arknights_db.paths import GAMEDATA_MAIN_STORY_DIR, OVERRIDES_DIR

SPEAKER_RE = re.compile(r'\[name="([^"]+)"\]', re.IGNORECASE)
SPRITE_CHAR_RE = re.compile(r"(?:char|avg)_(\d+_[a-zA-Z0-9]+)")
SPRITE_NPC_RE = re.compile(r"(avg_npc_\d+)")
CHARACTER_LINE_RE = re.compile(r"^\[(?:Character|charslot)\b", re.IGNORECASE)


def load_story_aliases() -> tuple[dict[str, str], dict[str, str]]:
    path = OVERRIDES_DIR / "story_aliases.json"
    if not path.exists():
        return {}, {}
    data = json.loads(path.read_text(encoding="utf-8"))
    return data.get("speaker_aliases", {}), data.get("sprite_prefix_aliases", {})


def build_chapter_name_map(story_review_table: dict) -> dict[str, tuple[str, str]]:
    """从 story_review_table 构建 storyTxt -> (chapter_id, chapter_name)。"""
    txt_to_chapter: dict[str, tuple[str, str]] = {}
    for chapter_id, chapter_info in story_review_table.items():
        chapter_name = chapter_info.get("name", chapter_id)
        for st in chapter_info.get("infoUnlockDatas") or []:
            story_txt = (st.get("storyTxt") or "").replace("\\", "/").strip("/")
            if story_txt:
                txt_to_chapter[story_txt] = (chapter_id, chapter_name)
    return txt_to_chapter


def build_person_maps(regular_chars: list) -> tuple[dict[str, str], dict[str, str]]:
    """
    构建按角色本人（本体+全部异格+阿米娅三形态统一）归组的映射：
    - name_to_person: 代号 -> person_id
    - char_to_person: 任意 char_id -> person_id
    """
    name_to_person: dict[str, str] = {}
    char_to_person: dict[str, str] = {}
    for c in regular_chars:
        person_id = c.alter_base_char_id or c.canonical_operator_id
        char_to_person[c.char_id] = person_id
        char_to_person[c.canonical_operator_id] = person_id
        name_to_person[c.raw["name"]] = person_id
        if c.raw.get("appellation"):
            name_to_person.setdefault(c.raw["appellation"].strip(), person_id)
    return name_to_person, char_to_person


def infer_npc_sprite_aliases(
    script_texts: list[str],
    name_to_person: dict[str, str],
    speaker_aliases: dict[str, str],
) -> dict[str, str]:
    """
    基于全部主线剧本中“立绘展示 avg_npc_X 后紧邻对话说话人”的共现频次，
    高置信度推断早期以 NPC 立绘出场的干员映射（例如逻各斯、塔露拉、号角、赫德雷等）。
    """
    co: dict[str, Counter[str]] = defaultdict(Counter)
    for text in script_texts:
        recent_npcs: list[str] = []
        for line in text.splitlines():
            s = line.strip()
            if not s:
                continue
            if CHARACTER_LINE_RE.match(s):
                found = SPRITE_NPC_RE.findall(s)
                if found:
                    recent_npcs = found
                elif "name" not in s.lower():
                    recent_npcs = []
            m = SPEAKER_RE.search(s)
            if m and recent_npcs:
                sp = m.group(1).strip()
                pid = speaker_aliases.get(sp) or name_to_person.get(sp)
                if pid:
                    for npc in recent_npcs:
                        co[npc][pid] += 1

    inferred: dict[str, str] = {}
    for npc, cnts in co.items():
        pid, top_count = cnts.most_common(1)[0]
        total = sum(cnts.values())
        if top_count >= 2 and (top_count / total) >= 0.45:
            inferred[npc] = pid
    return inferred


def parse_single_story_script(
    script_text: str,
    name_to_person: dict[str, str],
    speaker_aliases: dict[str, str],
    sprite_aliases: dict[str, str],
    char_to_person: dict[str, str] | None = None,
    npc_aliases: dict[str, str] | None = None,
) -> set[str]:
    """严格口径：同一脚本内同时出现某角色立绘指令（含干员立绘与映射 NPC 立绘）与说话人对话，返回其 person_id。"""
    sprite_hits: set[str] = set()
    speaker_hits: set[str] = set()
    c2p = char_to_person or {}
    npc_map = npc_aliases or {}

    for line in script_text.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        if CHARACTER_LINE_RE.match(stripped):
            for suffix in SPRITE_CHAR_RE.findall(stripped):
                cid = f"char_{suffix}"
                canonical = sprite_aliases.get(cid, cid)
                sprite_hits.add(c2p.get(canonical, canonical))
            for npc_id in SPRITE_NPC_RE.findall(stripped):
                if npc_id in npc_map:
                    sprite_hits.add(npc_map[npc_id])
        m_speaker = SPEAKER_RE.search(stripped)
        if m_speaker:
            speaker = m_speaker.group(1).strip()
            pid = speaker_aliases.get(speaker) or name_to_person.get(speaker)
            if pid:
                speaker_hits.add(c2p.get(pid, pid))

    return sprite_hits & speaker_hits


def extract_main_story_appearances(
    regular_chars: list,
    story_review_table: dict,
    main_story_dir: Path = GAMEDATA_MAIN_STORY_DIR,
) -> dict[str, list[dict]]:
    """遍历主线脚本目录，按角色本人 person_id 返回主线正式登场章节列表。"""
    name_to_person, char_to_person = build_person_maps(regular_chars)
    speaker_aliases_raw, sprite_aliases_raw = load_story_aliases()
    # 统一将别名目标也归一化到 person_id
    speaker_aliases = {k: char_to_person.get(v, v) for k, v in speaker_aliases_raw.items()}
    sprite_aliases = {k: char_to_person.get(v, v) for k, v in sprite_aliases_raw.items()}
    txt_to_chapter = build_chapter_name_map(story_review_table)

    txt_files = sorted(main_story_dir.rglob("*.txt")) if main_story_dir.exists() else []
    contents = [p.read_text(encoding="utf-8", errors="replace") for p in txt_files]
    npc_aliases = infer_npc_sprite_aliases(contents, name_to_person, speaker_aliases)

    person_chapter_counts: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    chapter_names: dict[str, str] = {}

    for txt_file, content in zip(txt_files, contents):
        rel_key = f"obt/main/{txt_file.name}".replace(".txt", "")
        rel_path = txt_file.relative_to(main_story_dir.parent.parent).as_posix().replace(".txt", "")
        chap_id, chap_name = txt_to_chapter.get(rel_path) or txt_to_chapter.get(rel_key) or (
            txt_file.stem.split("_")[0],
            txt_file.stem.split("_")[0],
        )
        chapter_names[chap_id] = chap_name

        matched = parse_single_story_script(
            content,
            name_to_person,
            speaker_aliases,
            sprite_aliases,
            char_to_person=char_to_person,
            npc_aliases=npc_aliases,
        )
        for pid in matched:
            person_chapter_counts[pid][chap_id] += 1

    result: dict[str, list[dict]] = {}
    for pid, chap_map in person_chapter_counts.items():
        result[pid] = [
            {
                "story_type": "main",
                "chapter_id": ch_id,
                "chapter_name": chapter_names.get(ch_id, ch_id),
                "stage_count": cnt,
            }
            for ch_id, cnt in sorted(chap_map.items())
        ]
    return result
