"""构建明日方舟编年史版本节点表（按国服实装日期聚合，关联活动名、类型色标与代表干员）。"""

from __future__ import annotations

import re
from collections import defaultdict
from datetime import datetime, timedelta, timezone

TZ_CN = timezone(timedelta(hours=8))
QUOTE_RE = re.compile(r"「([^」]+)」")


def _extract_story_review_dates(story_review_table: dict) -> list[tuple[str, str, str]]:
    """从 story_review_table 提取 (YYYY-MM-DD, name, entryType) 用于补全版本活动名。"""
    items: list[tuple[str, str, str]] = []
    for info in story_review_table.values():
        et = info.get("entryType")
        if et not in {"ACTIVITY", "MINI_ACTIVITY", "MAINLINE"}:
            continue
        start_ts = info.get("startTime") or 0
        if start_ts <= 0:
            continue
        dt = datetime.fromtimestamp(start_ts, tz=TZ_CN)
        items.append((dt.strftime("%Y-%m-%d"), (info.get("name") or "").strip(), et))
    return items


def _find_nearby_story_event(date_str: str, story_events: list[tuple[str, str, str]]) -> tuple[str, str] | None:
    """在 ±2 天内查找对应的官方主线/SideStory/故事集。"""
    try:
        target = datetime.strptime(date_str, "%Y-%m-%d")
    except ValueError:
        return None
    best: tuple[int, str, str] | None = None
    for ev_date, name, et in story_events:
        if not name:
            continue
        try:
            d = datetime.strptime(ev_date, "%Y-%m-%d")
        except ValueError:
            continue
        diff = abs((d - target).days)
        if diff <= 2:
            # 优先级：主线 > SideStory > 故事集
            prio = {"MAINLINE": 0, "ACTIVITY": 1, "MINI_ACTIVITY": 2}.get(et, 3)
            score = diff * 10 + prio
            if best is None or score < best[0]:
                best = (score, name, et)
    return (best[1], best[2]) if best else None


def _clean_source_title(src: str) -> str:
    s = (src or "").strip()
    if not s or s == "未知":
        return ""
    m = QUOTE_RE.search(s)
    if m and any(k in s for k in ("SideStory", "故事集", "集成战略", "限定寻访", "主线", "活动")):
        return m.group(1)
    # 去掉前缀如 [标准寻访]
    s = re.sub(r"^\[[^\]]+\]\s*", "", s)
    return s.strip()


def _pick_event_label_and_type(
    date_str: str,
    group_ops: list[dict],
    story_events: list[tuple[str, str, str]],
) -> tuple[str, str]:
    """为同一实装日期节点选出玩家最熟悉的名称与事件类型色标。"""
    if date_str == "2019-04-30":
        return "公测开服", "main"

    sources = [op.get("initial_release_source") or "" for op in group_ops]
    joined = " ".join(sources)
    has_collab = any(op.get("is_collab") for op in group_ops)
    has_limited = any(op.get("is_limited") and not op.get("is_collab") for op in group_ops)

    nearby = _find_nearby_story_event(date_str, story_events)

    # 确定事件类型（色标优先级：联动 > 限定/周年 > 主线 > SideStory > 故事集 > 常规）
    if has_collab:
        ev_type = "collab"
    elif has_limited:
        ev_type = "limited"
    elif (nearby and nearby[1] == "MAINLINE") or "主线" in joined:
        ev_type = "main"
    elif (nearby and nearby[1] == "ACTIVITY") or "SideStory" in joined:
        ev_type = "ss"
    elif (nearby and nearby[1] == "MINI_ACTIVITY") or "故事集" in joined:
        ev_type = "mini"
    else:
        ev_type = "standard"

    # 选出最直观的标题：优先官方 story_review 活动/主线名 -> 非寻访活动名 -> 寻访名 -> 当期高星干员名
    title = ""
    if nearby:
        title = nearby[0]
    if not title:
        for s in sources:
            if any(k in s for k in ("SideStory", "故事集", "集成战略", "主线", "庆典", "签到", "凭证")):
                cand = _clean_source_title(s)
                if cand:
                    title = cand
                    break
    if not title:
        for s in sources:
            cand = _clean_source_title(s)
            if cand:
                title = cand
                break
    if not title:
        # 兜底：按最高星排前 2 名干员代号拼接（如最新一期 莫菲丝 / 罗兰）
        top_names = [op["code_name"] for op in sorted(group_ops, key=lambda o: (-o["rarity_num"], o["code_name"]))[:2]]
        title = " / ".join(top_names)

    return title, ev_type


def build_timeline_events(operators: list[dict], story_review_table: dict) -> list[dict]:
    """按 cn_release_date 聚合全部实装节点，产出编年史事件列表。"""
    story_events = _extract_story_review_dates(story_review_table)
    by_date: dict[str, list[dict]] = defaultdict(list)
    for op in operators:
        d = op.get("cn_release_date")
        if d:
            by_date[d].append(op)

    events: list[dict] = []
    for date_str in sorted(by_date.keys()):
        group = sorted(
            by_date[date_str],
            key=lambda o: (-o["rarity_num"], -int(o.get("is_limited", False)), o["code_name"]),
        )
        title, ev_type = _pick_event_label_and_type(date_str, group, story_events)
        # 保留当期最多 8 名干员头像（涵盖六星、五星、赠送与商店干员，按星级降序排列）
        reps: list[dict] = []
        seen_canon: set[str] = set()
        for op in group:
            cid = op["canonical_operator_id"]
            if cid in seen_canon:
                continue
            seen_canon.add(cid)
            reps.append(
                {
                    "char_id": op["char_id"],
                    "code_name": op["code_name"],
                    "rarity_num": op["rarity_num"],
                    "acq_tier1": op.get("acq_tier1", ""),
                    "avatar_path": op.get("avatar_path"),
                }
            )
            if len(reps) >= 8:
                break

        events.append(
            {
                "release_date": date_str,
                "year": date_str[:4],
                "month_day": date_str[5:].replace("-", "/"),
                "title": title,
                "event_type": ev_type,
                "operator_count": len({o["canonical_operator_id"] for o in group}),
                "record_count": len(group),
                "rep_operators": reps,
                "operator_names": [o["code_name"] for o in group],
            }
        )

    return events
