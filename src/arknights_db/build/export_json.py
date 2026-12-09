"""导出前端友好的轻量化 operators.core.json 与按干员拆分的 voices/*.json。"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

from arknights_db.paths import DIST_DIR, VOICES_DIST_DIR


def export_json_bundle(dataset: dict) -> tuple[Path, Path]:
    """导出 dist/operators.core.json 与 dist/voices/<char_id>.json。"""
    DIST_DIR.mkdir(parents=True, exist_ok=True)
    VOICES_DIST_DIR.mkdir(parents=True, exist_ok=True)

    operators = dataset["operators"]
    unique_ops = {op["canonical_operator_id"] for op in operators}

    core_records = []
    for op in operators:
        core_item = {
            k: v
            for k, v in op.items()
            if k not in ("voices", "profile_stories")
        }
        core_records.append(core_item)

        voice_payload = {
            "char_id": op["char_id"],
            "code_name": op["code_name"],
            "cv": op["cv"],
            "voices": op["voices"],
        }
        (VOICES_DIST_DIR / f"{op['char_id']}.json").write_text(
            json.dumps(voice_payload, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

    core_payload = {
        "meta": {
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "total_records": len(operators),
            "unique_operators": len(unique_ops),
            "sub_professions_count": len(dataset["sub_professions"]),
        },
        "sub_professions": dataset["sub_professions"],
        "operators": core_records,
    }

    core_path = DIST_DIR / "operators.core.json"
    core_path.write_text(
        json.dumps(core_payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return core_path, VOICES_DIST_DIR
