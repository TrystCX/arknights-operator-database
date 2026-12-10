"""从 PRTS Wiki 官方 MediaWiki API 拉取并缓存干员元信息。"""

from __future__ import annotations

import json
import time
import urllib.parse
import urllib.request
from pathlib import Path

from arknights_db.paths import PRTS_RAW_DIR

PRTS_API_URL = "https://prts.wiki/api.php"
USER_AGENT = "ArknightsDBBuilder/1.0 (local-research; Python)"

WIKI_PAGES = {
    "release_dates": "干员上线时间一览",
    "operator_list": "PRTS:Gameinfo/国服/干员一览",
    "exclusive_operators": "干员一览/专属干员",
    "recruit_pool": "公开招募",
}

PARSED_HTML_PAGES = {
    "release_dates_html": "干员上线时间一览",
    "operator_list_html": "干员一览",
    "garrison_p1_html": "卫戍协议/2024/PRTS卫戍记录",
    "garrison_p2_1_html": "卫戍协议：盟约/PRTS盟约记录/干员数据库",
    "garrison_p2_2_html": "卫戍协议：盟约 下半/PRTS盟约记录/干员数据库",
}


def _api_get(params: dict[str, str | int]) -> dict:
    query = urllib.parse.urlencode(params)
    url = f"{PRTS_API_URL}?{query}"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=30) as resp:
        raw = resp.read().decode("utf-8")
    return json.loads(raw)


def fetch_prts_page_wikitext(title: str, cache_path: Path, force: bool = False) -> dict:
    """拉取单个 Wiki 页面的最新 wikitext 并缓存到 JSON。"""
    if cache_path.exists() and not force:
        return json.loads(cache_path.read_text(encoding="utf-8"))

    data = _api_get(
        {
            "action": "query",
            "prop": "revisions",
            "titles": title,
            "rvprop": "content|timestamp",
            "rvslots": "main",
            "format": "json",
            "formatversion": 2,
        }
    )
    pages = data.get("query", {}).get("pages", [])
    page = pages[0] if pages else {}
    revisions = page.get("revisions", [])
    content = ""
    timestamp = ""
    if revisions:
        rev = revisions[0]
        timestamp = rev.get("timestamp", "")
        content = rev.get("slots", {}).get("main", {}).get("content", "") or rev.get("content", "")

    payload = {
        "title": title,
        "missing": bool(page.get("missing", False)),
        "timestamp": timestamp,
        "content": content,
    }
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    cache_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return payload


def fetch_prts_cargo_chara(cache_path: Path, force: bool = False) -> list[dict]:
    """通过 PRTS Cargo 接口拉取 chara 表基础字段（最多 500+ 条分页）。"""
    if cache_path.exists() and not force:
        return json.loads(cache_path.read_text(encoding="utf-8"))

    rows: list[dict] = []
    offset = 0
    limit = 500
    while True:
        data = _api_get(
            {
                "action": "cargoquery",
                "tables": "chara",
                "fields": "name,rarity,profession,position,obtainMethod,cn,charId,sortId",
                "limit": limit,
                "offset": offset,
                "format": "json",
            }
        )
        batch = data.get("cargoquery", [])
        if not batch:
            break
        for item in batch:
            if isinstance(item, dict) and "title" in item:
                rows.append(item["title"])
        if len(batch) < limit:
            break
        offset += limit
        time.sleep(0.2)

    cache_path.parent.mkdir(parents=True, exist_ok=True)
    cache_path.write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf-8")
    return rows


def fetch_prts_parsed_html(title: str, cache_path: Path, force: bool = False) -> str:
    """通过 action=parse 拉取展开模板/Cargo 后的渲染 HTML 并缓存。"""
    if cache_path.exists() and not force:
        return cache_path.read_text(encoding="utf-8")

    data = _api_get(
        {
            "action": "parse",
            "page": title,
            "prop": "text",
            "format": "json",
            "formatversion": 2,
        }
    )
    html = data.get("parse", {}).get("text", "")
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    cache_path.write_text(html, encoding="utf-8")
    return html


def fetch_prts_all(force: bool = False) -> dict[str, int]:
    """拉取全部需要用到的 PRTS 页面与渲染 HTML。"""
    PRTS_RAW_DIR.mkdir(parents=True, exist_ok=True)
    summary: dict[str, int] = {}

    for key, title in WIKI_PAGES.items():
        print(f"[prts] 正在拉取 Wikitext: {title} ...")
        payload = fetch_prts_page_wikitext(title, PRTS_RAW_DIR / f"{key}.json", force=force)
        summary[key] = len(payload.get("content", ""))
        time.sleep(0.2)

    for key, title in PARSED_HTML_PAGES.items():
        print(f"[prts] 正在拉取渲染 HTML: {title} ...")
        html = fetch_prts_parsed_html(title, PRTS_RAW_DIR / f"{key}.html", force=force)
        summary[key] = len(html)
        time.sleep(0.2)

    print(f"[prts] 拉取完成: {summary}")
    return summary
