"""从 Kengxxiao/ArknightsGameData 稀疏拉取并缓存国服解包数据。"""

from __future__ import annotations

import subprocess
from pathlib import Path

from arknights_db.paths import DATA_RAW_DIR, GAMEDATA_REPO_DIR

REPO_URL = "https://github.com/Kengxxiao/ArknightsGameData.git"

SPARSE_PATHS = [
    "zh_CN/gamedata/excel/character_table.json",
    "zh_CN/gamedata/excel/char_patch_table.json",
    "zh_CN/gamedata/excel/char_meta_table.json",
    "zh_CN/gamedata/excel/handbook_info_table.json",
    "zh_CN/gamedata/excel/handbook_team_table.json",
    "zh_CN/gamedata/excel/charword_table.json",
    "zh_CN/gamedata/excel/skill_table.json",
    "zh_CN/gamedata/excel/skin_table.json",
    "zh_CN/gamedata/excel/uniequip_table.json",
    "zh_CN/gamedata/excel/battle_equip_table.json",
    "zh_CN/gamedata/excel/range_table.json",
    "zh_CN/gamedata/excel/story_review_table.json",
    "zh_CN/gamedata/excel/activity_table.json",
    "zh_CN/gamedata/story/obt/main",
    "zh_CN/gamedata/story/obt/guide",
    "zh_CN/gamedata/story/obt/memory",
    "zh_CN/gamedata/story/activities",
]


def _run_git(args: list[str], cwd: Path) -> str:
    proc = subprocess.run(
        ["git", *args],
        cwd=str(cwd),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=True,
    )
    return proc.stdout.strip()


def fetch_gamedata(force_update: bool = True) -> dict[str, str]:
    """拉取或增量更新 ArknightsGameData 稀疏工作区。"""
    DATA_RAW_DIR.mkdir(parents=True, exist_ok=True)

    if not (GAMEDATA_REPO_DIR / ".git").exists():
        print(f"[gamedata] 正在稀疏克隆 {REPO_URL} ...")
        _run_git(
            [
                "clone",
                "--depth",
                "1",
                "--filter=blob:none",
                "--sparse",
                REPO_URL,
                str(GAMEDATA_REPO_DIR),
            ],
            cwd=DATA_RAW_DIR,
        )
        _run_git(["sparse-checkout", "set", "--no-cone", *SPARSE_PATHS], cwd=GAMEDATA_REPO_DIR)
    else:
        _run_git(["sparse-checkout", "set", "--no-cone", *SPARSE_PATHS], cwd=GAMEDATA_REPO_DIR)
        if force_update:
            print("[gamedata] 正在更新本地 ArknightsGameData 缓存...")
            _run_git(["pull", "--ff-only"], cwd=GAMEDATA_REPO_DIR)

    commit_hash = _run_git(["rev-parse", "--short", "HEAD"], cwd=GAMEDATA_REPO_DIR)
    commit_msg = _run_git(["log", "-1", "--pretty=%s"], cwd=GAMEDATA_REPO_DIR)
    commit_date = _run_git(["log", "-1", "--pretty=%ci"], cwd=GAMEDATA_REPO_DIR)
    print(f"[gamedata] 就绪: {commit_hash} ({commit_date}) {commit_msg}")
    return {
        "commit": commit_hash,
        "date": commit_date,
        "message": commit_msg,
    }
