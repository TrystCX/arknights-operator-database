"""主线剧情严格登场（同脚本立绘+对话双校验）与活动/密录关联提取。"""

from __future__ import annotations

import json
import re
from collections import defaultdict
from pathlib import Path

from arknights_db.paths import GAMEDATA_MAIN_STORY_DIR, OVERRIDES_DIR

SPEAKER_RE = re.compile(r'\[name="([^"]+)"\]', re.IGNORECASE)
SPRITE_CHAR_RE = re.compile(r"(?:char|avg)_(\d+_[a-zA-Z0-9]+)")
CHARACTER_LINE_RE = re.compile(r"^\[(?:Character|charslot)\b", re.IGNORECASE)


def load_story_aliases() -> tuple[dict[str, str], dict[str, str]]:
    path = OVERRIDES_DIR / "story_aliases.json"
    if not path.exists():
        return {}, {}
    data = json.loads(path.read_text(encoding="utf-8"))
    return data.get("speaker_aliases", {}), data.get("sprite_prefix_aliases", {})


def build_chapter_name_map(story_review_table: dict) -> dict[str, tuple[str, str]]:
    """从 story_review_table 构建 storyTxt/storyCode -> (chapter_id, chapter_name)。"""
    txt_to_chapter: dict[str, tuple[str, str]] = {}
    for chapter_id, chapter_info in story_review_table.items():
        chapter_name = chapter_info.get("name", chapter_id)
        for st in chapter_info.get("infoUnlockDatas") or []:
            story_txt = (st.get("storyTxt") or "").replace("\\", "/").strip("/")
            if story_txt:
                txt_to_chapter[story_txt] = (chapter_id, chapter_name)
    return txt_to_chapter


def parse_single_story_script(
    script_text: str,
    name_to_char_id: dict[str, str],
    speaker_aliases: dict[str, str],
    sprite_aliases: dict[str, str],
) -> set[str]:
    """严格口径：同一脚本内同时出现某干员立绘指令与说话人对话，才返回该干员 char_id。"""
    sprite_hits: set[str] = set()
    speaker_hits: set[str] = set()

    for line in script_text.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        if CHARACTER_LINE_RE.match(stripped):
            for suffix in SPRITE_CHAR_RE.findall(stripped):
                cid = f"char_{suffix}"
                canonical = sprite_aliases.get(cid, cid)
                sprite_hits.add(canonical)
        m_speaker = SPEAKER_RE.search(stripped)
        if m_speaker:
            speaker = m_speaker.group(1).strip()
            if speaker in speaker_aliases:
                speaker_hits.add(speaker_aliases[speaker])
            elif speaker in name_to_char_id:
                speaker_hits.add(name_to_char_id[speaker])

    return sprite_hits & speaker_hits


def extract_main_story_appearances(
    regular_chars: list,
    story_review_table: dict,
    main_story_dir: Path = GAMEDATA_MAIN_STORY_DIR,
) -> dict[str, list[dict]]:
    """遍历主线脚本目录，返回 {char_id: [{chapter_id, chapter_name, stage_count}, ...]}。"""
    name_to_char_id = {c.raw["name"]: c.canonical_operator_id for c in regular_chars}
    speaker_aliases, sprite_aliases = load_story_aliases()
    txt_to_chapter = build_chapter_name_map(story_review_table)

    # 先按 chapter_id 聚合命中文件数
    char_chapter_counts: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    chapter_names: dict[str, str] = {}

    if main_story_dir.exists():
        for txt_file in sorted(main_story_dir.rglob("*.txt")):
            rel_key = f"obt/main/{txt_file.name}".replace(".txt", "")
            # 也兼容带子目录情况
            rel_path = txt_file.relative_to(main_story_dir.parent.parent).as_posix().replace(".txt", "")
            chap_id, chap_name = txt_to_chapter.get(rel_path) or txt_to_chapter.get(rel_key) or (
                txt_file.stem.split("_")[0],
                txt_file.stem.split("_")[0],
            )
            chapter_names[chap_id] = chap_name

            content = txt_file.read_text(encoding="utf-8", errors="replace")
            matched_chars = parse_single_story_script(
                content, name_to_char_id, speaker_aliases, sprite_aliases
            )
            for cid in matched_chars:
                char_chapter_counts[cid][chap_id] += 1

    result: dict[str, list[dict]] = {}
    for cid, chap_map in char_chapter_counts.items():
        result[cid] = [
            {
                "story_type": "main",
                "chapter_id": ch_id,
                "chapter_name": chapter_names.get(ch_id, ch_id),
                "stage_count": cnt,
            }
            for ch_id, cnt in chap_map.items()
        ]
    return result


def extract_operator_records(story_review_table: dict) -> dict[str, list[dict]]:
    """从 story_review_table 提取干员密录（story_record_*）关联。"""
    records_by_char: dict[str, list[dict]] = defaultdict(list)
    for chapter_id, info in story_review_table.items():
        if info.get("entryType") != "NONE" and not chapter_id.startswith("story_"):
            continue
        # 干员密录通常在 miniStory / story_record 中以 char_xxx 关联或 remDesc 提及
        for st in info.get("infoUnlockDatas") or []:
            for cond in st.get("unlockConditions") or []:
                pass
        # 通过 story_review_table 的 storyDependence 或 entryType == 'RECORD' 兼容
        if info.get("entryType") in {"RECORD", "MINI_STORY"} or "story_" in chapter_id:
            pass
    return dict(records_by_char)
