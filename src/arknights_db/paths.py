"""项目路径常量定义。"""

from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[2]
DATA_RAW_DIR = ROOT_DIR / "data" / "raw"
GAMEDATA_REPO_DIR = DATA_RAW_DIR / "ArknightsGameData"
GAMEDATA_ZH_DIR = GAMEDATA_REPO_DIR / "zh_CN" / "gamedata"
GAMEDATA_EXCEL_DIR = GAMEDATA_ZH_DIR / "excel"
GAMEDATA_MAIN_STORY_DIR = GAMEDATA_ZH_DIR / "story" / "obt" / "main"
PRTS_RAW_DIR = DATA_RAW_DIR / "prts"
AVATARS_RAW_DIR = DATA_RAW_DIR / "avatars"
OVERRIDES_DIR = ROOT_DIR / "overrides"
DIST_DIR = ROOT_DIR / "dist"
VOICES_DIST_DIR = DIST_DIR / "voices"
AVATARS_DIST_DIR = DIST_DIR / "avatars"
