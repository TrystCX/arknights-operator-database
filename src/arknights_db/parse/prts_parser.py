"""PRTS Wiki 渲染 HTML 解析：国服上线时间、首发途径与获取方式。"""

from __future__ import annotations

import html as html_lib
import re

from arknights_db.paths import PRTS_RAW_DIR

TR_RE = re.compile(r"<tr[^>]*>(.*?)</tr>", re.DOTALL)
TD_RE = re.compile(r"<td[^>]*>(.*?)</td>", re.DOTALL)
TAG_RE = re.compile(r"<[^>]+>")
TITLE_ATTR_RE = re.compile(r'title="([^"]+)"')
DATE_RE = re.compile(r"(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日(?:\s*(\d{1,2}:\d{2}))?")

GARRISON_PHASE_ORDER = (
    "一期(2024初版)",
    "二期·上半",
    "二期·下半",
    "三期·上半",
    "三期·下半",
)

GARRISON_PRTS_PAGES = (
    ("一期(2024初版)", "garrison_p1_help_html", "卫戍协议/2024/帮助"),
    ("二期·上半", "garrison_p2_1_html", "卫戍协议：盟约/PRTS盟约记录/干员数据库"),
    ("二期·下半", "garrison_p2_2_html", "卫戍协议：盟约 下半/PRTS盟约记录/干员数据库"),
)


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


def _load_or_fetch_html(cache_name: str, wiki_title: str) -> str:
    path = PRTS_RAW_DIR / f"{cache_name}.html"
    if path.exists():
        return path.read_text(encoding="utf-8")
    try:
        from arknights_db.fetch.prts import fetch_prts_parsed_html

        return fetch_prts_parsed_html(wiki_title, path, force=False)
    except Exception:
        return ""


def parse_garrison_pools(regular_chars: list, activity_table: dict | None = None) -> dict[str, list[str]]:
    """
    解析全部 5 个卫戍协议官方固定干员池（一期2024、二期上下半、三期上下半），
    返回 {char_id: [按时间顺序排列的期次标签]}。
    """
    name_to_cid: dict[str, str] = {}
    valid_cids: set[str] = set()
    for c in regular_chars:
        valid_cids.add(c.char_id)
        name_to_cid.setdefault(c.raw["name"].strip(), c.char_id)

    phases_by_cid: dict[str, set[str]] = {}

    def _add(cid: str, phase: str) -> None:
        if cid in valid_cids:
            phases_by_cid.setdefault(cid, set()).add(phase)

    # 1. 一期 / 二期·上半 / 二期·下半：解析 PRTS 渲染 HTML
    for phase_label, cache_name, wiki_title in GARRISON_PRTS_PAGES:
        raw_html = _load_or_fetch_html(cache_name, wiki_title)
        if not raw_html:
            continue
        if cache_name == "garrison_p1_help_html":
            for tb_html in re.findall(r"<table[^>]*>.*?</table>", raw_html, re.DOTALL):
                if "参战干员一览" not in tb_html:
                    continue
                for t in TITLE_ATTR_RE.findall(tb_html):
                    clean_t = html_lib.unescape(t).strip()
                    if clean_t in name_to_cid:
                        _add(name_to_cid[clean_t], phase_label)
                break
            continue
        for tr_inner in TR_RE.findall(raw_html):
            tds = TD_RE.findall(tr_inner)
            if len(tds) < 2:
                continue
            for t in TITLE_ATTR_RE.findall(tds[0]):
                clean_t = html_lib.unescape(t).strip()
                if clean_t in name_to_cid:
                    _add(name_to_cid[clean_t], phase_label)
                    break

    # 2. 三期·上半 (V3_1) / 三期·下半 (V3_1_1)：直读本地解包 activity_table.json
    if activity_table:
        ac3 = ((activity_table.get("activity") or {}).get("AUTOCHESS") or {}).get("act3autochess") or {}
        for ver_key, phase_label in (("V3_1", "三期·上半"), ("V3_1_1", "三期·下半")):
            shop = (ac3.get(ver_key) or {}).get("charShopChessDatas") or {}
            for entry in shop.values():
                if not isinstance(entry, dict) or entry.get("isHidden"):
                    continue
                cid = entry.get("tmplId") or entry.get("charId")
                if cid:
                    _add(cid, phase_label)

    order_index = {p: idx for idx, p in enumerate(GARRISON_PHASE_ORDER)}
    return {
        cid: sorted(phases, key=lambda p: order_index.get(p, 99))
        for cid, phases in phases_by_cid.items()
    }
