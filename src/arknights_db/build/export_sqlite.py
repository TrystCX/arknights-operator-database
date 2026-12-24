"""导出完整的 SQLite 关系型数据库（含 FTS5 台词全文索引）。"""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path

from arknights_db.paths import DIST_DIR

SCHEMA_SQL = """
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;

CREATE TABLE operators (
    char_id TEXT PRIMARY KEY,
    canonical_operator_id TEXT NOT NULL,
    code_name TEXT NOT NULL,
    appellation TEXT,
    rarity_num INTEGER NOT NULL,
    rarity_label TEXT NOT NULL,
    profession TEXT NOT NULL,
    profession_code TEXT NOT NULL,
    sub_profession TEXT NOT NULL,
    sub_profession_id TEXT NOT NULL,
    position TEXT NOT NULL,
    faction TEXT NOT NULL,
    is_class_change INTEGER NOT NULL,
    class_change_label TEXT,
    is_alter INTEGER NOT NULL,
    alter_base_char_id TEXT,
    alter_base_code_name TEXT,
    is_collab INTEGER NOT NULL,
    is_limited INTEGER NOT NULL,
    cn_release_date TEXT,
    cn_release_datetime TEXT,
    initial_release_source TEXT,
    acq_tier1 TEXT,
    acq_tier2_json TEXT,
    tags_json TEXT,
    trait_text TEXT,
    max_hp INTEGER,
    max_atk INTEGER,
    max_def INTEGER,
    max_res INTEGER,
    max_pot_dp_cost INTEGER,
    max_pot_block INTEGER,
    base_attack_time REAL,
    respawn_time INTEGER,
    illustrator TEXT,
    gender TEXT,
    combat_experience TEXT,
    birthplace TEXT,
    birthday TEXT,
    race TEXT,
    height_raw TEXT,
    height_cm REAL,
    infection_text TEXT,
    is_infected TEXT,
    exam_physical_strength TEXT,
    exam_physical_strength_score INTEGER,
    exam_mobility TEXT,
    exam_mobility_score INTEGER,
    exam_physical_resilience TEXT,
    exam_physical_resilience_score INTEGER,
    exam_tactical_acumen TEXT,
    exam_tactical_acumen_score INTEGER,
    exam_combat_skill TEXT,
    exam_combat_skill_score INTEGER,
    exam_originium_arts_assimilation TEXT,
    exam_originium_arts_assimilation_score INTEGER,
    arts_special_type TEXT,
    main_story_appeared INTEGER NOT NULL,
    main_story_chapters_json TEXT,
    voice_count INTEGER NOT NULL,
    avatar_path TEXT,
    aliases_json TEXT,
    skin_count INTEGER NOT NULL,
    skin_brands_json TEXT,
    garrison_appeared INTEGER NOT NULL,
    garrison_phases_json TEXT,
    damage_types_json TEXT,
    anti_air_type TEXT,
    is_limited_companion INTEGER NOT NULL,
    limited_series TEXT,
    acq_categories_json TEXT,
    release_activity_type TEXT,
    release_activity_name TEXT,
    story_types_json TEXT,
    story_groups_json TEXT,
    module_count INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_ops_canonical ON operators(canonical_operator_id);
CREATE INDEX idx_ops_rarity ON operators(rarity_num);
CREATE INDEX idx_ops_prof ON operators(profession, sub_profession);
CREATE INDEX idx_ops_release ON operators(cn_release_date);
CREATE INDEX idx_ops_faction ON operators(faction);
CREATE INDEX idx_ops_race ON operators(race);
CREATE INDEX idx_ops_gender ON operators(gender);
CREATE INDEX idx_ops_main_story ON operators(main_story_appeared);
CREATE INDEX idx_ops_arts ON operators(exam_originium_arts_assimilation, arts_special_type);
CREATE INDEX idx_ops_skin_count ON operators(skin_count);
CREATE INDEX idx_ops_garrison ON operators(garrison_appeared);
CREATE INDEX idx_ops_anti_air ON operators(anti_air_type);
CREATE INDEX idx_ops_limited_series ON operators(limited_series);
CREATE INDEX idx_ops_release_act_type ON operators(release_activity_type);

CREATE TABLE operator_details (
    char_id TEXT PRIMARY KEY REFERENCES operators(char_id) ON DELETE CASCADE,
    talents_json TEXT NOT NULL,
    skills_json TEXT NOT NULL,
    modules_json TEXT NOT NULL,
    profile_stories_json TEXT NOT NULL,
    cv_json TEXT NOT NULL,
    default_illusts_json TEXT NOT NULL,
    skins_json TEXT NOT NULL,
    combat_data_json TEXT NOT NULL DEFAULT '{}',
    voice_packs_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE operator_story_appearances (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    char_id TEXT NOT NULL REFERENCES operators(char_id) ON DELETE CASCADE,
    story_type TEXT NOT NULL,
    chapter_id TEXT NOT NULL,
    chapter_name TEXT NOT NULL,
    stage_count INTEGER NOT NULL
);
CREATE INDEX idx_story_char ON operator_story_appearances(char_id);
CREATE INDEX idx_story_chap ON operator_story_appearances(chapter_id);

CREATE TABLE operator_voices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    char_id TEXT NOT NULL REFERENCES operators(char_id) ON DELETE CASCADE,
    voice_id TEXT NOT NULL,
    voice_title TEXT NOT NULL,
    voice_text TEXT NOT NULL,
    unlock_type TEXT,
    word_key TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_voices_char ON operator_voices(char_id);

CREATE VIRTUAL TABLE operator_voices_fts USING fts5(
    char_id UNINDEXED,
    code_name,
    voice_title,
    voice_text,
    tokenize='trigram'
);

CREATE TABLE dict_sub_professions (
    sub_profession_id TEXT PRIMARY KEY,
    sub_profession_name TEXT NOT NULL,
    profession TEXT NOT NULL,
    category INTEGER NOT NULL
);

CREATE TABLE dict_timeline_events (
    release_date TEXT PRIMARY KEY,
    year TEXT NOT NULL,
    month_day TEXT NOT NULL,
    title TEXT NOT NULL,
    event_type TEXT NOT NULL,
    operator_count INTEGER NOT NULL,
    record_count INTEGER NOT NULL,
    rep_operators_json TEXT NOT NULL,
    operator_names_json TEXT NOT NULL
);
"""


def export_sqlite(dataset: dict, out_path: Path | None = None) -> Path:
    """原子写入 dist/arknights.sqlite。"""
    DIST_DIR.mkdir(parents=True, exist_ok=True)
    target = out_path or (DIST_DIR / "arknights.sqlite")
    tmp_path = target.with_suffix(".sqlite.tmp")
    if tmp_path.exists():
        tmp_path.unlink()

    conn = sqlite3.connect(str(tmp_path))
    try:
        conn.executescript(SCHEMA_SQL)

        conn.executemany(
            """
            INSERT INTO dict_sub_professions (sub_profession_id, sub_profession_name, profession, category)
            VALUES (:sub_profession_id, :sub_profession_name, :profession, :category)
            """,
            dataset["sub_professions"],
        )

        conn.executemany(
            """
            INSERT INTO dict_timeline_events (
                release_date, year, month_day, title, event_type,
                operator_count, record_count, rep_operators_json, operator_names_json
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (
                    ev["release_date"],
                    ev["year"],
                    ev["month_day"],
                    ev["title"],
                    ev["event_type"],
                    ev["operator_count"],
                    ev["record_count"],
                    json.dumps(ev["rep_operators"], ensure_ascii=False),
                    json.dumps(ev["operator_names"], ensure_ascii=False),
                )
                for ev in dataset.get("timeline_events", [])
            ],
        )

        op_rows = []
        detail_rows = []
        story_rows = []
        voice_rows = []
        fts_rows = []

        for op in dataset["operators"]:
            op_rows.append(
                (
                    op["char_id"],
                    op["canonical_operator_id"],
                    op["code_name"],
                    op["appellation"],
                    op["rarity_num"],
                    op["rarity_label"],
                    op["profession"],
                    op["profession_code"],
                    op["sub_profession"],
                    op["sub_profession_id"],
                    op["position"],
                    op["faction"],
                    int(op["is_class_change"]),
                    op["class_change_label"],
                    int(op["is_alter"]),
                    op["alter_base_char_id"],
                    op["alter_base_code_name"],
                    int(op["is_collab"]),
                    int(op["is_limited"]),
                    op["cn_release_date"],
                    op["cn_release_datetime"],
                    op["initial_release_source"],
                    op["acq_tier1"],
                    json.dumps(op["acq_tier2_list"], ensure_ascii=False),
                    json.dumps(op["tags"], ensure_ascii=False),
                    op["trait_text"],
                    op["max_hp"],
                    op["max_atk"],
                    op["max_def"],
                    op["max_res"],
                    op["max_pot_dp_cost"],
                    op["max_pot_block"],
                    op["base_attack_time"],
                    op["respawn_time"],
                    op["illustrator"],
                    op["gender"],
                    op["combat_experience"],
                    op["birthplace"],
                    op["birthday"],
                    op["race"],
                    op["height_raw"],
                    op["height_cm"],
                    op["infection_text"],
                    op["is_infected"],
                    op["exam_physical_strength"],
                    op["exam_physical_strength_score"],
                    op["exam_mobility"],
                    op["exam_mobility_score"],
                    op["exam_physical_resilience"],
                    op["exam_physical_resilience_score"],
                    op["exam_tactical_acumen"],
                    op["exam_tactical_acumen_score"],
                    op["exam_combat_skill"],
                    op["exam_combat_skill_score"],
                    op["exam_originium_arts_assimilation"],
                    op["exam_originium_arts_assimilation_score"],
                    op["arts_special_type"],
                    int(op["main_story_appeared"]),
                    json.dumps(op["main_story_chapters"], ensure_ascii=False),
                    op["voice_count"],
                    op.get("avatar_path"),
                    json.dumps(op.get("aliases", []), ensure_ascii=False),
                    int(op.get("skin_count", 0)),
                    json.dumps(op.get("skin_brands", []), ensure_ascii=False),
                    int(bool(op.get("garrison_appeared", False))),
                    json.dumps(op.get("garrison_phases", []), ensure_ascii=False),
                    json.dumps(op.get("damage_types", []), ensure_ascii=False),
                    op.get("anti_air_type", "无法对空"),
                    int(bool(op.get("is_limited_companion", False))),
                    op.get("limited_series"),
                    json.dumps(op.get("acq_categories", []), ensure_ascii=False),
                    op.get("release_activity_type", "常规卡池"),
                    op.get("release_activity_name", ""),
                    json.dumps(op.get("story_types", []), ensure_ascii=False),
                    json.dumps(op.get("story_groups", []), ensure_ascii=False),
                    int(op.get("module_count", len(op.get("modules", [])))),
                )
            )

            detail_rows.append(
                (
                    op["char_id"],
                    json.dumps(op["talents"], ensure_ascii=False),
                    json.dumps(op["skills"], ensure_ascii=False),
                    json.dumps(op["modules"], ensure_ascii=False),
                    json.dumps(op["profile_stories"], ensure_ascii=False),
                    json.dumps(op["cv"], ensure_ascii=False),
                    json.dumps(op.get("default_illusts", []), ensure_ascii=False),
                    json.dumps(op.get("skins", []), ensure_ascii=False),
                    json.dumps(op.get("combat") or {}, ensure_ascii=False),
                    json.dumps(op.get("voice_packs", []), ensure_ascii=False),
                )
            )

            for st in op["main_story_details"]:
                story_rows.append(
                    (
                        op["char_id"],
                        st["story_type"],
                        st["chapter_id"],
                        st["chapter_name"],
                        st["stage_count"],
                    )
                )

            for v in op["voices"]:
                voice_rows.append(
                    (
                        op["char_id"],
                        v["voice_id"],
                        v["voice_title"],
                        v["voice_text"],
                        v["unlock_type"],
                        v.get("word_key") or op["char_id"],
                    )
                )
                fts_rows.append(
                    (
                        op["char_id"],
                        op["code_name"],
                        v["voice_title"],
                        v["voice_text"],
                    )
                )

        conn.executemany(
            f"INSERT INTO operators VALUES ({','.join(['?'] * 76)})",
            op_rows,
        )
        conn.executemany(
            "INSERT INTO operator_details VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            detail_rows,
        )
        conn.executemany(
            "INSERT INTO operator_story_appearances (char_id, story_type, chapter_id, chapter_name, stage_count) VALUES (?, ?, ?, ?, ?)",
            story_rows,
        )
        conn.executemany(
            "INSERT INTO operator_voices (char_id, voice_id, voice_title, voice_text, unlock_type, word_key) VALUES (?, ?, ?, ?, ?, ?)",
            voice_rows,
        )
        conn.executemany(
            "INSERT INTO operator_voices_fts (char_id, code_name, voice_title, voice_text) VALUES (?, ?, ?, ?)",
            fts_rows,
        )
        conn.commit()
    finally:
        conn.close()

    if target.exists():
        target.unlink()
    tmp_path.replace(target)
    return target
