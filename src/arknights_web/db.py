"""SQLite 只读连接。"""

from __future__ import annotations

import sqlite3
from pathlib import Path

from arknights_db.paths import DIST_DIR, STORIES_DB_PATH

DB_PATH = DIST_DIR / "arknights.sqlite"


def connect(db_path: Path = DB_PATH) -> sqlite3.Connection:
    """以只读模式打开数据库，行以 dict 风格访问。"""
    if not db_path.exists():
        raise FileNotFoundError(f"找不到数据库 {db_path}，请先运行 python -m arknights_db build")
    conn = sqlite3.connect(f"{db_path.as_uri()}?mode=ro", uri=True, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def connect_stories(db_path: Path = STORIES_DB_PATH) -> sqlite3.Connection | None:
    """以只读模式打开独立剧情数据库；尚未构建时返回 None。"""
    if not db_path.exists():
        return None
    conn = sqlite3.connect(f"{db_path.as_uri()}?mode=ro", uri=True, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn
