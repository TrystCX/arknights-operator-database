"""PRTS Wiki 渲染 HTML 解析：国服上线时间、首发途径与获取方式。"""

from __future__ import annotations

import html as html_lib
import re

from arknights_db.paths import PRTS_RAW_DIR

TR_RE = re.compile(r"<tr[^>]*>(.*?)</tr>", re.DOTALL)
TD_RE = re.compile(r"<td[^>]*>(.*?)</td>", re.DOTALL)
TAG_RE = re.compile(r"<[^>]+>")
DATE_RE = re.compile(r"(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日(?:\s*(\d{1,2}:\d{2}))?")


def _clean_cell(raw_html: str) -> str:
    text = TAG_RE.sub(" ", raw_html)
    text = html_lib.unescape(text)
    return " ".join(text.split())


def parse_cn_datetime(raw_date: str) -> tuple[str | None, str | None]:
    m = DATE_RE.search(raw_date or "")
    if not m:
        return None, None
    y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
    hm = m.group(4) or "00:00"
    date_str = f"{y:04d}-{mo:02d}-{d:02d}"
    return date_str, f"{date_str} {hm}:00"


def parse_prts_release_table() -> dict[str, dict]:
    """解析 PRTS 干员上线时间一览 HTML，返回 {code_name: {...}}。"""
    path = PRTS_RAW_DIR / "release_dates_html.html"
    if not path.exists():
        return {}
    raw_html = path.read_text(encoding="utf-8")
    result: dict[str, dict] = {}

    for tr_inner in TR_RE.findall(raw_html):
        tds = TD_RE.findall(tr_inner)
        if len(tds) < 5:
            continue
        code_name = _clean_cell(tds[0])
        rarity_str = _clean_cell(tds[1])
        raw_time = _clean_cell(tds[2])
        source = _clean_cell(tds[3])
        obtain_method = _clean_cell(tds[4])
        if not code_name:
            continue
        cn_date, cn_datetime = parse_cn_datetime(raw_time)
        result[code_name] = {
            "code_name": code_name,
            "prts_rarity": rarity_str,
            "cn_release_date": cn_date,
            "cn_release_datetime": cn_datetime,
            "initial_release_source": source,
            "raw_obtain_method": obtain_method,
        }
    return result
