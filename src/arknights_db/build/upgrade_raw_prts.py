"""从 PRTS Wiki 官方解包原图索引无损升级本地低分辨率立绘（如 1024x1024 缩水图）。"""

from __future__ import annotations

import io
import json
import re
import sqlite3
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import numpy as np
from PIL import Image

from arknights_db.build.illust_focus import (
    _atomic_write,
    compute_focus_map,
    safe_illust_name,
)
from arknights_db.paths import DIST_DIR, ILLUSTS_RAW_CACHE_DIR, ROOT_DIR

PRTS_API = "https://prts.wiki/api.php"
USER_AGENT = "ArknightsDBBuilder/1.0 (local-research; Python)"
_PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
_REPORT_PATH = ROOT_DIR / "data" / "cache" / "prts_upgrade_report.json"

_SKIN_NUM_RE = re.compile(r"^立绘_(.+)_skin(\d+)\.png$")


def _prts_get_json(params: dict[str, object], timeout: int = 20) -> dict:
    url = PRTS_API + "?" + urllib.parse.urlencode({"format": "json", **params})
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fetch_prts_illust_index() -> tuple[dict[str, dict], dict[str, list[dict]]]:
    """分页拉取 PRTS 全站 立绘_*.png 文件列表。"""
    index: dict[str, dict] = {}
    skins_by_op: dict[str, list[dict]] = {}
    aicontinue: str | None = None
    pages = 0

    while True:
        params: dict[str, object] = {
            "action": "query",
            "list": "allimages",
            "aiprefix": "立绘_",
            "ailimit": 500,
            "aiprop": "size|url",
        }
        if aicontinue:
            params["aicontinue"] = aicontinue

        data = _prts_get_json(params)
        pages += 1
        items = data.get("query", {}).get("allimages", []) or []
        for item in items:
            name = str(item.get("name") or "")
            if not name.endswith(".png"):
                continue
            rec = {
                "name": name,
                "width": int(item.get("width") or 0),
                "height": int(item.get("height") or 0),
                "size": int(item.get("size") or 0),
                "url": str(item.get("url") or ""),
            }
            index[name] = rec
            m = _SKIN_NUM_RE.match(name)
            if m:
                op_name = m.group(1)
                rec_with_num = {**rec, "skin_num": int(m.group(2))}
                skins_by_op.setdefault(op_name, []).append(rec_with_num)

        cont = data.get("continue") or {}
        next_tok = cont.get("aicontinue")
        if not next_tok:
            break
        aicontinue = str(next_tok)
        time.sleep(0.15)

    for op_name in skins_by_op:
        skins_by_op[op_name].sort(key=lambda r: r["skin_num"])

    print(f"[prts-upgrade] 已拉取 PRTS 立绘索引：{len(index)} 个文件（共 {pages} 页）")
    return index, skins_by_op


def _default_suffix(skin_id: str, portrait_id: str) -> str | None:
    if skin_id.endswith("#1"):
        return "1"
    if skin_id.endswith("#1+"):
        return "1+"
    if skin_id.endswith("#2"):
        return "2"
    if portrait_id.endswith("_1"):
        return "1"
    if portrait_id.endswith("_1+"):
        return "1+"
    if portrait_id.endswith("_2"):
        return "2"
    return None


def _same_artwork_score(local_img: Image.Image, cand_img: Image.Image) -> float:
    """裁去纯透明边后计算 64x64 共同不透明像素的 3 通道 RGB ZNCC，防错配。"""
    la = local_img.convert("RGBA")
    ca = cand_img.convert("RGBA")
    lb = la.getbbox()
    cb = ca.getbbox()
    if lb:
        la = la.crop(lb)
    if cb:
        ca = ca.crop(cb)
    lw, lh = la.size
    cw, ch = ca.size
    if lw < 8 or lh < 8 or cw < 8 or ch < 8:
        return -1.0

    ar_l = lw / lh
    ar_c = cw / ch
    if abs(ar_l - ar_c) / max(ar_l, ar_c) > 0.18:
        return -1.0

    size = (64, 64)
    arr_l = np.array(la.resize(size, Image.Resampling.BILINEAR), dtype=np.float32)
    arr_c = np.array(ca.resize(size, Image.Resampling.BILINEAR), dtype=np.float32)
    mask = (arr_l[..., 3] > 128) & (arr_c[..., 3] > 128)
    n = int(mask.sum())
    if n < 120:
        return -1.0

    v1 = arr_l[..., :3][mask].reshape(-1)
    v2 = arr_c[..., :3][mask].reshape(-1)
    v1 = v1 - v1.mean()
    v2 = v2 - v2.mean()
    denom = float(np.sqrt((v1 * v1).sum()) * np.sqrt((v2 * v2).sum()))
    if denom < 1e-3:
        return -1.0
    return float((v1 * v2).sum() / denom)


def _download_png(url: str, timeout: int = 35, retries: int = 2) -> bytes | None:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    for attempt in range(retries + 1):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                data = resp.read()
            if len(data) >= 16 and data[:8] == _PNG_MAGIC:
                return data
            return None
        except urllib.error.HTTPError as exc:
            if exc.code == 404:
                return None
            if exc.code in (429, 502, 503, 504):
                time.sleep(1.5 * (attempt + 1))
                continue
            return None
        except Exception:
            time.sleep(1.0 * (attempt + 1))
    return None


def _build_candidates(
    prts_index: dict[str, dict],
    skins_by_op: dict[str, list[dict]],
    db_path: Path,
) -> list[dict]:
    """扫描数据库与本地 raw PNG，生成待升级候选任务列表。"""
    tasks: list[dict] = []
    seen_pids: set[str] = set()
    conn = sqlite3.connect(str(db_path))
    try:
        rows = conn.execute(
            """
            SELECT o.char_id, o.code_name, d.default_illusts_json, d.skins_json
            FROM operators o
            JOIN operator_details d ON o.char_id = d.char_id
            ORDER BY o.char_id
            """
        ).fetchall()
    finally:
        conn.close()

    for _cid, code_name, d_json, s_json in rows:
        # 1) 默认立绘（精0 / 精1+ / 精2）
        for item in json.loads(d_json or "[]"):
            pid = (item.get("portrait_id") or "").strip()
            if not pid or pid in seen_pids:
                continue
            seen_pids.add(pid)
            sname = safe_illust_name(pid)
            raw_path = ILLUSTS_RAW_CACHE_DIR / f"{sname}.png"
            if not raw_path.exists():
                continue
            try:
                with Image.open(raw_path) as im:
                    lw, lh = im.size
            except Exception:
                continue
            suffix = _default_suffix(str(item.get("skin_id") or ""), pid)
            if not suffix:
                continue
            prts_name = f"立绘_{code_name}_{suffix}.png"
            rec = prts_index.get(prts_name)
            if not rec:
                continue
            if max(rec["width"], rec["height"]) >= max(lw, lh) + 128 and max(rec["width"], rec["height"]) >= 1200:
                tasks.append(
                    {
                        "portrait_id": pid,
                        "code_name": code_name,
                        "label": str(item.get("label") or suffix),
                        "kind": "default",
                        "local_w": lw,
                        "local_h": lh,
                        "local_bytes": raw_path.stat().st_size,
                        "min_score": 0.80,
                        "candidates": [rec],
                    }
                )

        # 2) 时装皮肤（首选按顺序 skin{idx}，备选同干员其余更高清 skin*）
        op_skins = skins_by_op.get(code_name) or []
        for idx, sk in enumerate(json.loads(s_json or "[]"), start=1):
            pid = (sk.get("portrait_id") or "").strip()
            if not pid or pid in seen_pids:
                continue
            seen_pids.add(pid)
            sname = safe_illust_name(pid)
            raw_path = ILLUSTS_RAW_CACHE_DIR / f"{sname}.png"
            if not raw_path.exists():
                continue
            try:
                with Image.open(raw_path) as im:
                    lw, lh = im.size
            except Exception:
                continue

            higher = [r for r in op_skins if max(r["width"], r["height"]) >= max(lw, lh) + 128 and max(r["width"], r["height"]) >= 1200]
            if not higher:
                continue
            preferred_name = f"立绘_{code_name}_skin{idx}.png"
            ordered = sorted(higher, key=lambda r: (0 if r["name"] == preferred_name else 1, r["skin_num"]))
            tasks.append(
                {
                    "portrait_id": pid,
                    "code_name": code_name,
                    "label": str(sk.get("skin_name") or f"skin{idx}"),
                    "kind": "skin",
                    "local_w": lw,
                    "local_h": lh,
                    "local_bytes": raw_path.stat().st_size,
                    "min_score": 0.85,
                    "candidates": ordered,
                }
            )

    return tasks


def upgrade_raw_from_prts(
    *,
    workers: int = 6,
    dry_run: bool = False,
    db_path: Path | None = None,
) -> dict:
    """扫描并从 PRTS Wiki 无损升级分辨率更高的官方立绘原图及对应半身锚点。"""
    target_db = db_path or (DIST_DIR / "arknights.sqlite")
    prts_index, skins_by_op = fetch_prts_illust_index()
    tasks = _build_candidates(prts_index, skins_by_op, target_db)

    default_cnt = sum(1 for t in tasks if t["kind"] == "default")
    skin_cnt = sum(1 for t in tasks if t["kind"] == "skin")
    est_bytes = sum(t["candidates"][0]["size"] - t["local_bytes"] for t in tasks)
    print(
        f"[prts-upgrade] 发现待升级候选 {len(tasks)} 张（默认立绘={default_cnt}, 时装={skin_cnt}，"
        f"预估净增约 {est_bytes / 1024 / 1024:.1f} MB）"
    )

    if dry_run:
        return {
            "dry_run": True,
            "candidates": len(tasks),
            "default_candidates": default_cnt,
            "skin_candidates": skin_cnt,
            "estimated_delta_mb": round(est_bytes / 1024 / 1024, 1),
            "sample": [
                {
                    "portrait_id": t["portrait_id"],
                    "code_name": t["code_name"],
                    "label": t["label"],
                    "local": f"{t['local_w']}x{t['local_h']}",
                    "prts": f"{t['candidates'][0]['width']}x{t['candidates'][0]['height']}",
                    "prts_file": t["candidates"][0]["name"],
                }
                for t in tasks[:20]
            ],
        }

    if not tasks:
        print("[prts-upgrade] 本地立绘已全部达到 PRTS 最高分辨率，无需升级。")
        return {"upgraded": 0, "skipped": 0, "failed": 0}

    ILLUSTS_RAW_CACHE_DIR.mkdir(parents=True, exist_ok=True)

    lock = threading.Lock()
    upgraded: list[dict] = []
    skipped: list[dict] = []
    failed: list[dict] = []
    done = 0
    t0 = time.perf_counter()

    def _job(task: dict) -> tuple[str, dict]:
        pid = task["portrait_id"]
        sname = safe_illust_name(pid)
        raw_path = ILLUSTS_RAW_CACHE_DIR / f"{sname}.png"
        min_score = task["min_score"]

        try:
            with Image.open(raw_path) as lim:
                local_img = lim.copy()
        except Exception as exc:
            return "fail", {"portrait_id": pid, "code_name": task["code_name"], "error": f"read_local: {exc}"}

        best_score = -1.0
        best_file = ""
        dl_errors = 0

        for cand in task["candidates"]:
            url = cand["url"]
            if not url:
                continue
            raw_bytes = _download_png(url)
            if raw_bytes is None:
                dl_errors += 1
                continue
            try:
                cand_img = Image.open(io.BytesIO(raw_bytes))
                cand_img.load()
            except Exception:
                dl_errors += 1
                continue

            score = _same_artwork_score(local_img, cand_img)
            if score > best_score:
                best_score = score
                best_file = cand["name"]

            if score >= min_score:
                new_w, new_h = cand_img.size
                _atomic_write(raw_path, raw_bytes)
                return "upgraded", {
                    "portrait_id": pid,
                    "code_name": task["code_name"],
                    "label": task["label"],
                    "kind": task["kind"],
                    "old_size": f"{task['local_w']}x{task['local_h']}",
                    "new_size": f"{new_w}x{new_h}",
                    "old_bytes": task["local_bytes"],
                    "new_bytes": len(raw_bytes),
                    "zncc": round(score, 4),
                    "prts_file": cand["name"],
                }

        if dl_errors == len(task["candidates"]) and dl_errors > 0:
            return "fail", {"portrait_id": pid, "code_name": task["code_name"], "error": "download_failed"}

        return "skipped", {
            "portrait_id": pid,
            "code_name": task["code_name"],
            "label": task["label"],
            "best_score": round(best_score, 4),
            "best_file": best_file,
            "min_score": min_score,
        }

    with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        futures = [pool.submit(_job, t) for t in tasks]
        for fut in as_completed(futures):
            status, info = fut.result()
            with lock:
                done += 1
                if status == "upgraded":
                    upgraded.append(info)
                elif status == "skipped":
                    skipped.append(info)
                else:
                    failed.append(info)
                if done % 25 == 0 or done == len(tasks):
                    elapsed = time.perf_counter() - t0
                    print(
                        f"[prts-upgrade] 进度 {done}/{len(tasks)}（已升级={len(upgraded)}, "
                        f"未过校验跳过={len(skipped)}, 失败={len(failed)}, 耗时 {elapsed:.1f}s）"
                    )

    # 局部重算已升级立绘对应的 half-body focus 锚点（务必传全量 pids，以免 compute_focus_map 丢弃其余条目！）
    upgraded_pids = [u["portrait_id"] for u in upgraded]
    focus_audit = None
    if upgraded_pids:
        from arknights_db.build.illust_focus import collect_portrait_ids

        all_pids = collect_portrait_ids(target_db)
        print(f"[prts-upgrade] 正在为 {len(upgraded_pids)} 张新升级立绘局部更新半身锚点（保留其余 {len(all_pids) - len(upgraded_pids)} 条）...")
        focus_audit = compute_focus_map(all_pids, force=False, workers=min(4, max(1, workers)))

    report = {
        "total_candidates": len(tasks),
        "upgraded_count": len(upgraded),
        "skipped_count": len(skipped),
        "failed_count": len(failed),
        "total_added_mb": round(sum(u["new_bytes"] - u["old_bytes"] for u in upgraded) / 1024 / 1024, 1),
        "upgraded": sorted(upgraded, key=lambda x: x["portrait_id"]),
        "skipped": sorted(skipped, key=lambda x: x["portrait_id"]),
        "failed": failed,
        "focus_update": {
            k: focus_audit.get(k)
            for k in ("total_computed", "valid_rate_pct", "low_conf_lt_0_58")
        }
        if focus_audit
        else None,
    }
    _REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    _REPORT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(
        f"[prts-upgrade] 完成！成功升级 {len(upgraded)}/{len(tasks)} 张，跳过 {len(skipped)}，失败 {len(failed)}，"
        f"报告: {_REPORT_PATH}"
    )
    return report
