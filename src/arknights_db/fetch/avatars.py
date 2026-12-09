"""从 yuanyan3060/ArknightsGameResource 下载干员头像 PNG 到本地缓存。"""

from __future__ import annotations

import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from arknights_db.paths import AVATARS_RAW_DIR

AVATAR_URL = "https://raw.githubusercontent.com/yuanyan3060/ArknightsGameResource/main/avatar/{}.png"
USER_AGENT = "ArknightsDBBuilder/1.0 (local-research; Python)"


def _download(name: str, dest: Path, retries: int = 3) -> bool:
    """下载单张头像；404 直接返回 False，网络错误重试。"""
    req = urllib.request.Request(AVATAR_URL.format(name), headers={"User-Agent": USER_AGENT})
    for attempt in range(retries):
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                data = resp.read()
            tmp = dest.with_suffix(".part")
            tmp.write_bytes(data)
            tmp.replace(dest)
            return True
        except urllib.error.HTTPError as exc:
            if exc.code == 404:
                return False
        except (urllib.error.URLError, TimeoutError, OSError):
            pass
        time.sleep(1.0 * (attempt + 1))
    return False


def fetch_avatars(char_ids: list[str]) -> dict[str, int]:
    """为给定 char_id 下载头像 PNG（已存在则跳过），返回统计。"""
    AVATARS_RAW_DIR.mkdir(parents=True, exist_ok=True)
    todo = [cid for cid in char_ids if not (AVATARS_RAW_DIR / f"{cid}.png").exists()]
    print(f"[avatars] 共 {len(char_ids)} 个，需下载 {len(todo)} 个...")

    def _job(cid: str) -> tuple[str, bool]:
        return cid, _download(cid, AVATARS_RAW_DIR / f"{cid}.png")

    failed: list[str] = []
    with ThreadPoolExecutor(max_workers=8) as pool:
        for cid, ok in pool.map(_job, todo):
            if not ok:
                failed.append(cid)

    if failed:
        print(f"[avatars] 下载失败 {len(failed)} 个: {failed}")
    return {"total": len(char_ids), "downloaded": len(todo) - len(failed), "failed": len(failed)}
