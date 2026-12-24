"""项目路径常量定义。"""

from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[2]
DATA_RAW_DIR = ROOT_DIR / "data" / "raw"
GAMEDATA_REPO_DIR = DATA_RAW_DIR / "ArknightsGameData"
GAMEDATA_ZH_DIR = GAMEDATA_REPO_DIR / "zh_CN" / "gamedata"
GAMEDATA_EXCEL_DIR = GAMEDATA_ZH_DIR / "excel"
GAMEDATA_MAIN_STORY_DIR = GAMEDATA_ZH_DIR / "story" / "obt" / "main"
GAMEDATA_STORY_DIR = GAMEDATA_ZH_DIR / "story"
PRTS_RAW_DIR = DATA_RAW_DIR / "prts"
AVATARS_RAW_DIR = DATA_RAW_DIR / "avatars"
PORTRAITS_RAW_DIR = DATA_RAW_DIR / "portraits"
ILLUSTS_RAW_CACHE_DIR = ROOT_DIR / "data" / "cache" / "illusts_raw"
VOICES_AUDIO_CACHE_DIR = ROOT_DIR / "data" / "cache" / "voices"
OVERRIDES_DIR = ROOT_DIR / "overrides"
ILLUST_FOCUS_PATH = OVERRIDES_DIR / "illust_focus.json"
OPERATOR_NICKNAMES_PATH = OVERRIDES_DIR / "operator_nicknames.json"
STORY_GROUP_ALIASES_PATH = OVERRIDES_DIR / "story_group_aliases.json"
DIST_DIR = ROOT_DIR / "dist"
STORIES_DB_PATH = DIST_DIR / "arknights_stories.sqlite"
VOICES_DIST_DIR = DIST_DIR / "voices"
AVATARS_DIST_DIR = DIST_DIR / "avatars"
