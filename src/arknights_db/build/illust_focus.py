"""离线拉取官方 portrait / 原图 PNG，并预计算干员立绘半身锚点表 (overrides/illust_focus.json)。"""

from __future__ import annotations

import json
import os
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
from PIL import Image, ImageDraw

from arknights_db.paths import (
    DIST_DIR,
    ILLUST_FOCUS_PATH,
    ILLUSTS_RAW_CACHE_DIR,
    PORTRAITS_RAW_DIR,
    ROOT_DIR,
)

FOCUS_MIN_SCORE = 0.68
FOCUS_HEAD_MIN_SCORE = 0.68
FOCUS_VERSION = 2

_SAFE_RE = re.compile(r"[^A-Za-z0-9_.-]")
_ILLUST_UA = "ArknightsDBBuilder/1.0 (local-research; Python)"
_DEFAULT_ILLUST_BASES = (
    "https://cdn.jsdelivr.net/gh/yuanyan3060/ArknightsGameResource@main",
    "https://gcore.jsdelivr.net/gh/yuanyan3060/ArknightsGameResource@main",
    "https://ghfast.top/https://raw.githubusercontent.com/yuanyan3060/ArknightsGameResource/main",
    "https://raw.githubusercontent.com/yuanyan3060/ArknightsGameResource/main",
)
_PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
_AUDIT_PATH = ROOT_DIR / "data" / "cache" / "illust_focus_audit.json"


def safe_illust_name(portrait_id: str) -> str:
    """与 arknights_web.app 中的缓存命名规则保持完全一致。"""
    return _SAFE_RE.sub("_", portrait_id)


def get_illust_bases() -> tuple[str, ...]:
    raw = os.environ.get("ARKNIGHTS_ILLUST_BASES", "").strip()
    if raw:
        bases = tuple(b.strip().rstrip("/") for b in raw.split(",") if b.strip())
        if bases:
            return bases
    return _DEFAULT_ILLUST_BASES


def collect_portrait_ids(db_path: Path | None = None) -> list[str]:
    """从 dist/arknights.sqlite 收集全部唯一保序的 portrait_id。"""
    target = db_path or (DIST_DIR / "arknights.sqlite")
    if not target.exists():
        raise FileNotFoundError(f"未找到数据库文件: {target}")
    seen: set[str] = set()
    ordered: list[str] = []
    conn = sqlite3.connect(str(target))
    try:
        for d_json, s_json in conn.execute("SELECT default_illusts_json, skins_json FROM operator_details"):
            for raw_json in (d_json, s_json):
                if not raw_json:
                    continue
                for item in json.loads(raw_json):
                    pid = (item.get("portrait_id") or "").strip()
                    if pid and pid not in seen:
                        seen.add(pid)
                        ordered.append(pid)
    finally:
        conn.close()
    return ordered


def _is_valid_png(path: Path) -> bool:
    try:
        if not path.exists() or path.stat().st_size < 16:
            return False
        with path.open("rb") as f:
            return f.read(8) == _PNG_MAGIC
    except OSError:
        return False


def _is_valid_image_bytes(data: bytes) -> bool:
    if len(data) < 16:
        return False
    if data[:8] == _PNG_MAGIC:
        return True
    if data[:3] == b"\xff\xd8\xff":
        return True
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return True
    return False


def _fetch_bytes(url: str, timeout: int) -> bytes | None:
    req = urllib.request.Request(url, headers={"User-Agent": _ILLUST_UA})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.read()
    except urllib.error.HTTPError as exc:
        if exc.code == 404:
            return None
        raise


def _fetch_resource(rel_path: str, timeout: int = 15) -> bytes | None:
    last_exc: Exception | None = None
    for base in get_illust_bases():
        url = f"{base}/{rel_path.lstrip('/')}"
        try:
            data = _fetch_bytes(url, timeout=timeout)
            if data is None:
                return None
            if _is_valid_image_bytes(data):
                return data
            last_exc = ValueError(f"无效图片字节: {url}")
        except Exception as exc:
            last_exc = exc
            continue
    if last_exc is not None:
        raise last_exc
    return None


def _atomic_write(dest: Path, data: bytes) -> None:
    tmp = dest.with_suffix(dest.suffix + f".{threading.get_ident()}.part")
    tmp.write_bytes(data)
    tmp.replace(dest)


def fetch_portraits(
    portrait_ids: list[str],
    *,
    force: bool = False,
    workers: int = 8,
) -> dict[str, int]:
    """并发拉取官方 180x360 portrait PNG 到 data/raw/portraits/。"""
    PORTRAITS_RAW_DIR.mkdir(parents=True, exist_ok=True)
    todo: list[str] = []
    for pid in portrait_ids:
        dest = PORTRAITS_RAW_DIR / f"{safe_illust_name(pid)}.png"
        if force or not _is_valid_png(dest):
            todo.append(pid)

    print(f"[portraits] 总计 {len(portrait_ids)}，待下载 {len(todo)}（跳过 {len(portrait_ids) - len(todo)}）")
    if not todo:
        return {"total": len(portrait_ids), "downloaded": 0, "skipped": len(portrait_ids), "missing": 0, "failed": 0}

    downloaded = 0
    missing = 0
    failed = 0
    failed_ids: list[str] = []
    done = 0

    def _job(pid: str) -> tuple[str, str]:
        dest = PORTRAITS_RAW_DIR / f"{safe_illust_name(pid)}.png"
        rel = f"portrait/{urllib.parse.quote(pid, safe='')}.png"
        for attempt in range(2):
            try:
                data = _fetch_resource(rel, timeout=12)
                if data is None:
                    return pid, "missing"
                _atomic_write(dest, data)
                return pid, "ok"
            except Exception:
                time.sleep(0.6 * (attempt + 1))
        return pid, "fail"

    with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        futures = [pool.submit(_job, pid) for pid in todo]
        for fut in as_completed(futures):
            pid, status = fut.result()
            done += 1
            if status == "ok":
                downloaded += 1
            elif status == "missing":
                missing += 1
            else:
                failed += 1
                failed_ids.append(pid)
            if done % 100 == 0 or done == len(todo):
                print(f"[portraits] 进度 {done}/{len(todo)}（成功={downloaded}, 404={missing}, 失败={failed}）")

    if failed_ids:
        print(f"[portraits] 失败样例: {failed_ids[:15]}")
    return {
        "total": len(portrait_ids),
        "downloaded": downloaded,
        "skipped": len(portrait_ids) - len(todo),
        "missing": missing,
        "failed": failed,
    }


def fetch_raw_illusts(
    portrait_ids: list[str],
    *,
    force: bool = False,
    workers: int = 8,
) -> dict[str, int]:
    """并发拉取官方原样无损 PNG 到 data/cache/illusts_raw/。"""
    ILLUSTS_RAW_CACHE_DIR.mkdir(parents=True, exist_ok=True)

    todo: list[str] = []
    for pid in portrait_ids:
        sname = safe_illust_name(pid)
        raw_dest = ILLUSTS_RAW_CACHE_DIR / f"{sname}.png"
        if force or not _is_valid_png(raw_dest):
            todo.append(pid)

    print(f"[raw-illusts] 总计 {len(portrait_ids)}，待下载 {len(todo)}（跳过 {len(portrait_ids) - len(todo)}）")
    if not todo:
        return {"total": len(portrait_ids), "downloaded": 0, "skipped": len(portrait_ids), "missing": 0, "failed": 0}

    downloaded = 0
    missing = 0
    failed = 0
    failed_ids: list[str] = []
    done = 0

    def _job(pid: str) -> tuple[str, str]:
        sname = safe_illust_name(pid)
        raw_dest = ILLUSTS_RAW_CACHE_DIR / f"{sname}.png"
        raw_bytes: bytes | None = None

        for attempt in range(2):
            try:
                raw_bytes = _fetch_resource(f"skin/{urllib.parse.quote(f'{pid}b', safe='')}.png", timeout=25)
                if raw_bytes is None:
                    raw_bytes = _fetch_resource(f"portrait/{urllib.parse.quote(pid, safe='')}.png", timeout=15)
                if raw_bytes is None:
                    return pid, "missing"
                _atomic_write(raw_dest, raw_bytes)
                return pid, "ok"
            except Exception:
                raw_bytes = None
                time.sleep(0.8 * (attempt + 1))
        return pid, "fail"

    with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        futures = [pool.submit(_job, pid) for pid in todo]
        for fut in as_completed(futures):
            pid, status = fut.result()
            done += 1
            if status == "ok":
                downloaded += 1
            elif status == "missing":
                missing += 1
            elif status == "fail":
                failed += 1
                failed_ids.append(pid)
            if done % 50 == 0 or done == len(todo):
                print(
                    f"[raw-illusts] 进度 {done}/{len(todo)}（新下原图={downloaded}, 404={missing}, 失败={failed}）"
                )

    if failed_ids:
        print(f"[raw-illusts] 失败样例: {failed_ids[:15]}")
    return {
        "total": len(portrait_ids),
        "downloaded": downloaded,
        "skipped": len(portrait_ids) - len(todo),
        "missing": missing,
        "failed": failed,
    }


def _zncc_fft(
    f_rgb: np.ndarray,
    f_a: np.ndarray,
    t_zero: np.ndarray,
    t_mask: np.ndarray,
    t_norm: float,
    n_pix: float,
    min_alpha_cov: float = 0.65,
) -> tuple[float, int, int]:
    """三通道 RGB FFT 归一化互相关，返回 (best_score, best_x, best_y)。"""
    H, W = f_rgb.shape[:2]
    th, tw = t_mask.shape
    if H < th or W < tw or n_pix < 16:
        return -1.0, 0, 0

    fh_fft = 1 << (H + th - 1).bit_length()
    fw_fft = 1 << (W + tw - 1).bit_length()
    F_m = np.fft.rfft2(t_mask[::-1, ::-1], (fh_fft, fw_fft))

    alpha_cov = np.fft.irfft2(np.fft.rfft2(f_a, (fh_fft, fw_fft)) * F_m, (fh_fft, fw_fft))[th - 1 : H, tw - 1 : W] / n_pix

    num = np.zeros((H - th + 1, W - tw + 1), dtype=np.float64)
    var = np.zeros((H - th + 1, W - tw + 1), dtype=np.float64)
    for c in range(3):
        fc = f_rgb[..., c]
        F_fc = np.fft.rfft2(fc, (fh_fft, fw_fft))
        F_fc2 = np.fft.rfft2(fc * fc, (fh_fft, fw_fft))
        F_tc = np.fft.rfft2(t_zero[::-1, ::-1, c], (fh_fft, fw_fft))
        num += np.fft.irfft2(F_fc * F_tc, (fh_fft, fw_fft))[th - 1 : H, tw - 1 : W]
        s1 = np.fft.irfft2(F_fc * F_m, (fh_fft, fw_fft))[th - 1 : H, tw - 1 : W]
        s2 = np.fft.irfft2(F_fc2 * F_m, (fh_fft, fw_fft))[th - 1 : H, tw - 1 : W]
        var += np.maximum(s2 - (s1 * s1) / n_pix, 0.0)

    denom = np.sqrt(np.maximum(var, 1e-3)) * t_norm
    ncc = np.where((alpha_cov > min_alpha_cov) & (var > n_pix * 60.0), num / denom, -1.0)
    idx = np.unravel_index(np.argmax(ncc), ncc.shape)
    return float(ncc[idx]), int(idx[1]), int(idx[0])


def _prepare_template(p_sub: Image.Image, tw: int, th: int) -> tuple[np.ndarray, np.ndarray, float, float] | None:
    t_arr = np.array(p_sub.resize((tw, th), Image.Resampling.BILINEAR), dtype=np.float32)
    t_mask = (t_arr[..., 3] > 180).astype(np.float32)
    n_pix = float(t_mask.sum())
    if n_pix < max(16.0, tw * th * 0.12):
        return None
    t_rgb = t_arr[..., :3]
    t_mean = (t_rgb * t_mask[..., None]).sum(axis=(0, 1), keepdims=True) / n_pix
    t_zero = (t_rgb - t_mean) * t_mask[..., None]
    t_norm = float(np.sqrt((t_zero**2).sum()))
    if t_norm < 1e-3:
        return None
    return t_zero, t_mask, t_norm, n_pix


def _coarse_to_fine_match(
    p_im: Image.Image,
    f_im: Image.Image,
    p_box: tuple[int, int, int, int],
    *,
    coarse_tw: int = 24,
    fine_tw: int = 40,
    num_scales: int = 34,
) -> tuple[float, float, float, float, float]:
    """给定 portrait 与完整预览图及模板裁剪区 p_box，返回 (score, x, y, w, h)（像素坐标，对应完整 portrait）。"""
    pw, ph = p_im.size
    fw, fh = f_im.size
    sub_w = p_box[2] - p_box[0]
    sub_h = p_box[3] - p_box[1]
    p_sub = p_im.crop(p_box)

    coarse_th = max(16, int(round(coarse_tw * sub_h / sub_w)))
    best = (-1.0, 0.0, 0.0, 0.0, 0.0, 0.1)

    tmpl_cache: dict[tuple[int, int], tuple[np.ndarray, np.ndarray, float, float] | None] = {}

    def _get_tmpl(tw: int, th: int):
        key = (tw, th)
        if key not in tmpl_cache:
            tmpl_cache[key] = _prepare_template(p_sub, tw, th)
        return tmpl_cache[key]

    # 阶段 1：全图粗搜（下界放宽至 0.032 以覆盖超广角大场景立绘）
    for rw_frac in np.geomspace(0.032, 1.15, max(num_scales, 42)):
        rw = float(rw_frac) * fw
        px_scale = rw / pw
        scale = (coarse_tw / sub_w) / px_scale
        sw = int(round(fw * scale))
        sh = int(round(fh * scale))

        tw_use, th_use = coarse_tw, coarse_th
        if max(sw, sh) > 640:
            shrink = 640.0 / max(sw, sh)
            if tw_use * shrink < 10:
                continue
            tw_use = max(10, int(round(tw_use * shrink)))
            th_use = max(10, int(round(th_use * shrink)))
            scale *= shrink
            sw = int(round(fw * scale))
            sh = int(round(fh * scale))

        if sw < tw_use + 1 or sh < th_use + 1:
            continue

        tmpl = _get_tmpl(tw_use, th_use)
        if tmpl is None:
            continue
        t_zero, t_mask, t_norm, n_pix = tmpl

        f_small = f_im.resize((sw, sh), Image.Resampling.BILINEAR)
        f_arr = np.array(f_small, dtype=np.float32)
        score, xs, ys = _zncc_fft(f_arr[..., :3], (f_arr[..., 3] > 180).astype(np.float32), t_zero, t_mask, t_norm, n_pix)
        if score > best[0]:
            sub_x = xs / scale
            sub_y = ys / scale
            fx = sub_x - p_box[0] * px_scale
            fy = sub_y - p_box[1] * px_scale
            fw_b = pw * px_scale
            fh_b = ph * px_scale
            best = (score, fx, fy, fw_b, fh_b, float(rw_frac))

    c_score, c_fx, c_fy, c_fw, c_fh, c_rw_frac = best
    if c_score <= 0:
        return c_score, c_fx, c_fy, c_fw, c_fh

    # 阶段 2：在粗搜候选框外扩 35% 的 ROI 内高分辨率精搜
    fine_th = max(24, int(round(fine_tw * sub_h / sub_w)))
    fine_tmpl = _prepare_template(p_sub, fine_tw, fine_th)
    if fine_tmpl is None:
        return c_score, c_fx, c_fy, c_fw, c_fh
    ft_zero, ft_mask, ft_norm, fn_pix = fine_tmpl

    pad_x = max(12.0, c_fw * 0.35)
    pad_y = max(16.0, c_fh * 0.35)
    roi_x0 = max(0, int(np.floor(c_fx - pad_x)))
    roi_y0 = max(0, int(np.floor(c_fy - pad_y)))
    roi_x1 = min(fw, int(np.ceil(c_fx + c_fw + pad_x)))
    roi_y1 = min(fh, int(np.ceil(c_fy + c_fh + pad_y)))
    if roi_x1 - roi_x0 < 20 or roi_y1 - roi_y0 < 20:
        return c_score, c_fx, c_fy, c_fw, c_fh

    roi = f_im.crop((roi_x0, roi_y0, roi_x1, roi_y1))
    roi_w, roi_h = roi.size

    fbest = (c_score, c_fx, c_fy, c_fw, c_fh)
    for mult in np.linspace(0.88, 1.12, 11):
        rw = c_rw_frac * float(mult) * fw
        px_scale = rw / pw
        scale = (fine_tw / sub_w) / px_scale
        sw = int(round(roi_w * scale))
        sh = int(round(roi_h * scale))
        if sw < fine_tw + 1 or sh < fine_th + 1 or max(sw, sh) > 640:
            continue
        r_small = roi.resize((sw, sh), Image.Resampling.BILINEAR)
        r_arr = np.array(r_small, dtype=np.float32)
        score, xs, ys = _zncc_fft(r_arr[..., :3], (r_arr[..., 3] > 180).astype(np.float32), ft_zero, ft_mask, ft_norm, fn_pix)
        if score > fbest[0]:
            sub_x = roi_x0 + xs / scale
            sub_y = roi_y0 + ys / scale
            fx = sub_x - p_box[0] * px_scale
            fy = sub_y - p_box[1] * px_scale
            fw_b = pw * px_scale
            fh_b = ph * px_scale
            fbest = (score, fx, fy, fw_b, fh_b)

    return fbest


def match_single_portrait(portrait_path: Path, illust_path: Path) -> dict | None:
    """对单对 (portrait PNG, raw PNG) 临时裁边做两阶段多尺度匹配，并输出原图归一化锚点与有效区上下界。"""
    p_im = Image.open(portrait_path).convert("RGBA")
    raw_im = Image.open(illust_path).convert("RGBA")
    pw, ph = p_im.size
    rw, rh = raw_im.size
    if pw < 20 or ph < 20 or rw < 20 or rh < 20:
        return None

    bbox = raw_im.getbbox() or (0, 0, rw, rh)
    bx0, by0, bx1, by1 = bbox
    bw = bx1 - bx0
    bh = by1 - by0
    if bw < 20 or bh < 20:
        return None

    f_im = raw_im.crop(bbox)
    if max(bw, bh) > 1600:
        f_im.thumbnail((1600, 1600), Image.Resampling.LANCZOS)
    fw, fh = f_im.size
    if fw < 20 or fh < 20:
        return None

    # 优先使用核心上半身区 (15, 20, 165, 240)
    core_box = (15, 20, pw - 15, min(ph - 40, 240)) if (pw >= 120 and ph >= 300) else (0, 0, pw, ph)
    core_alpha = np.array(p_im.crop(core_box))[..., 3]
    if (core_alpha > 180).mean() < 0.10:
        core_box = (0, 0, pw, ph)

    score, fx, fy, fw_b, fh_b = _coarse_to_fine_match(p_im, f_im, core_box)
    flipped = False
    method = "core"

    # 若得分偏低，尝试水平翻转后的 portrait
    if score < 0.72:
        p_flip = p_im.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        f_score, f_fx, f_fy, f_fw, f_fh = _coarse_to_fine_match(p_flip, f_im, core_box)
        if f_score > score + 0.05:
            score, fx, fy, fw_b, fh_b = f_score, f_fx, f_fy, f_fw, f_fh
            flipped = True

    # 低置信度二次头部补救（避开前景遮挡或底部衣摆差异）
    if score < FOCUS_MIN_SCORE and pw >= 120 and ph >= 240:
        head_box = (20, 15, pw - 20, 155)
        h_score, h_fx, h_fy, h_fw, h_fh = _coarse_to_fine_match(p_im, f_im, head_box, coarse_tw=24, fine_tw=38)
        if h_score >= FOCUS_HEAD_MIN_SCORE and h_score > score:
            score, fx, fy, fw_b, fh_b = h_score, h_fx, h_fy, h_fw, h_fh
            flipped = False
            method = "head"

    xp, yp, wp, hp = fx / fw, fy / fh, fw_b / fw, fh_b / fh
    entry: dict = {
        "x": round((bx0 + xp * bw) / rw, 4),
        "y": round((by0 + yp * bh) / rh, 4),
        "w": round((wp * bw) / rw, 4),
        "h": round((hp * bh) / rh, 4),
        "cy0": round(by0 / rh, 4),
        "cy1": round(by1 / rh, 4),
        "score": round(float(score), 4),
        "iw": rw,
        "ih": rh,
    }
    if flipped:
        entry["flipped"] = True
    if method != "core":
        entry["method"] = method
    return entry


def load_existing_focus() -> dict[str, dict]:
    if not ILLUST_FOCUS_PATH.exists():
        return {}
    try:
        data = json.loads(ILLUST_FOCUS_PATH.read_text(encoding="utf-8"))
        items = data.get("items")
        return items if isinstance(items, dict) else {}
    except Exception:
        return {}


def compute_focus_map(
    portrait_ids: list[str],
    *,
    force: bool = False,
    retry_low: bool = False,
    workers: int = 4,
) -> dict:
    """批量预计算所有立绘半身锚点，写入 overrides/illust_focus.json 与审计文件。"""
    existing = {} if force else load_existing_focus()
    items: dict[str, dict] = {}
    todo: list[tuple[str, Path, Path]] = []
    skipped = 0
    missing_assets = []

    for pid in portrait_ids:
        sname = safe_illust_name(pid)
        p_path = PORTRAITS_RAW_DIR / f"{sname}.png"
        f_path = ILLUSTS_RAW_CACHE_DIR / f"{sname}.png"
        if not p_path.exists() or not f_path.exists():
            missing_assets.append(pid)
            if pid in existing:
                items[pid] = existing[pid]
            continue

        if not force and pid in existing:
            old = existing[pid]
            try:
                with Image.open(f_path) as im:
                    iw, ih = im.size
                is_low = float(old.get("score", 0)) < FOCUS_MIN_SCORE
                if (
                    old.get("iw") == iw
                    and old.get("ih") == ih
                    and "score" in old
                    and "cy0" in old
                    and "cy1" in old
                    and not (retry_low and is_low)
                ):
                    items[pid] = old
                    skipped += 1
                    continue
            except Exception:
                pass

        todo.append((pid, p_path, f_path))

    print(f"[focus] 总计 {len(portrait_ids)}，待计算 {len(todo)}，复用旧结果 {skipped}，缺素材 {len(missing_assets)}")

    t0 = time.perf_counter()
    done = 0
    errors: list[str] = []

    if todo:
        def _job(args: tuple[str, Path, Path]) -> tuple[str, dict | None, str | None]:
            pid, p_path, f_path = args
            try:
                return pid, match_single_portrait(p_path, f_path), None
            except Exception as exc:
                return pid, None, str(exc)

        with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
            futures = [pool.submit(_job, arg) for arg in todo]
            for fut in as_completed(futures):
                pid, res, err = fut.result()
                done += 1
                if err or res is None:
                    errors.append(f"{pid}: {err or 'empty'}")
                else:
                    old = existing.get(pid)
                    if retry_low and old and float(res.get("score", 0)) <= float(old.get("score", 0)):
                        items[pid] = old
                    else:
                        items[pid] = res
                if done % 50 == 0 or done == len(todo):
                    elapsed = time.perf_counter() - t0
                    print(f"[focus] 进度 {done}/{len(todo)}（耗时 {elapsed:.1f}s，均 {elapsed/done*1000:.0f}ms/张）")

    # 排序保存，便于 git diff 审查
    sorted_items = {k: items[k] for k in sorted(items)}
    payload = {
        "version": FOCUS_VERSION,
        "min_score": FOCUS_MIN_SCORE,
        "items": sorted_items,
    }
    ILLUST_FOCUS_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp_json = ILLUST_FOCUS_PATH.with_suffix(".tmp.json")
    tmp_json.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp_json.replace(ILLUST_FOCUS_PATH)

    # 统计与审计报告
    high = [k for k, v in sorted_items.items() if v.get("score", 0) >= 0.75]
    mid = [k for k, v in sorted_items.items() if FOCUS_MIN_SCORE <= v.get("score", 0) < 0.75]
    low = [
        {"portrait_id": k, **v}
        for k, v in sorted(sorted_items.items(), key=lambda kv: kv[1].get("score", 0))
        if v.get("score", 0) < FOCUS_MIN_SCORE
    ]
    flipped_ids = [k for k, v in sorted_items.items() if v.get("flipped")]
    head_ids = [k for k, v in sorted_items.items() if v.get("method") == "head"]

    valid_rate = (len(high) + len(mid)) / max(len(sorted_items), 1) * 100.0
    audit = {
        "total_expected": len(portrait_ids),
        "total_computed": len(sorted_items),
        "high_conf_ge_0_75": len(high),
        "mid_conf_0_58_to_0_75": len(mid),
        "low_conf_lt_0_58": len(low),
        "valid_rate_pct": round(valid_rate, 2),
        "flipped_count": len(flipped_ids),
        "head_rescue_count": len(head_ids),
        "missing_assets": missing_assets,
        "errors": errors,
        "low_conf_items": low,
    }
    _AUDIT_PATH.parent.mkdir(parents=True, exist_ok=True)
    _AUDIT_PATH.write_text(json.dumps(audit, ensure_ascii=False, indent=2), encoding="utf-8")

    print(
        f"[focus] 完成！有效命中 {len(high) + len(mid)}/{len(sorted_items)} ({valid_rate:.1f}%)"
        f" [高>=0.75: {len(high)}, 中: {len(mid)}, 低: {len(low)}, 翻转: {len(flipped_ids)}, 头部补救: {len(head_ids)}]"
    )
    print(f"[focus] 已写入: {ILLUST_FOCUS_PATH}（审计: {_AUDIT_PATH}）")
    return audit


def render_focus_samples(out_path: Path, count: int = 20) -> Path:
    """生成抽样校验拼图：原 preview 图 + 匹配框 + 右下角官方 portrait 对照。"""
    items = load_existing_focus()
    if not items:
        raise RuntimeError("overrides/illust_focus.json 为空，无法生成校验图")

    # 选取代表性样本：缪尔赛思 4 张 + 高分 + 中分 + 低分边界
    picks: list[str] = []
    preferred = [
        "char_249_mlyss_1",
        "char_249_mlyss_2",
        "char_249_mlyss_boc#8",
        "char_249_mlyss_ambienceSynesthesia#6",
        "char_002_amiya_1",
        "char_002_amiya_2",
        "char_1035_wisdel_2",
        "char_4133_logos_2",
    ]
    for pid in preferred:
        if pid in items and pid not in picks:
            picks.append(pid)

    by_score = sorted(items.items(), key=lambda kv: kv[1].get("score", 0))
    # 低分边界 6 张 + 均匀采样补足
    for pid, _ in by_score[:6]:
        if pid not in picks:
            picks.append(pid)
    step = max(1, len(by_score) // max(1, count))
    for i in range(0, len(by_score), step):
        if len(picks) >= count:
            break
        pid = by_score[i][0]
        if pid not in picks:
            picks.append(pid)
    picks = picks[:count]

    cols = 4
    rows = (len(picks) + cols - 1) // cols
    cell_w, cell_h = 360, 320
    canvas = Image.new("RGB", (cols * cell_w, rows * cell_h), (24, 26, 30))
    draw = ImageDraw.Draw(canvas)

    for idx, pid in enumerate(picks):
        info = items[pid]
        sname = safe_illust_name(pid)
        f_path = ILLUSTS_RAW_CACHE_DIR / f"{sname}.png"
        p_path = PORTRAITS_RAW_DIR / f"{sname}.png"
        if not f_path.exists():
            continue
        r, c = divmod(idx, cols)
        ox, oy = c * cell_w, r * cell_h

        im = Image.open(f_path).convert("RGBA")
        # 居中缩放放入左侧 270x285 区域
        area_w, area_h = 270, 280
        scale = min(area_w / im.width, area_h / im.height)
        nw, nh = max(1, int(im.width * scale)), max(1, int(im.height * scale))
        resized = im.resize((nw, nh), Image.Resampling.BILINEAR)
        px = ox + 8 + (area_w - nw) // 2
        py = oy + 28 + (area_h - nh) // 2
        bg = Image.new("RGBA", resized.size, (38, 42, 48, 255))
        bg.alpha_composite(resized)
        canvas.paste(bg.convert("RGB"), (px, py))

        # 画匹配框
        bx0 = px + info["x"] * nw
        by0 = py + info["y"] * nh
        bx1 = bx0 + info["w"] * nw
        by1 = by0 + info["h"] * nh
        sc = info.get("score", 0)
        color = (34, 197, 94) if sc >= 0.75 else (245, 158, 11) if sc >= FOCUS_MIN_SCORE else (239, 68, 68)
        draw.rectangle([bx0, by0, bx1, by1], outline=color, width=2)

        # 右侧贴原始 portrait 对照
        if p_path.exists():
            pim = Image.open(p_path).convert("RGBA")
            pt = pim.resize((68, 136), Image.Resampling.BILINEAR)
            pbg = Image.new("RGBA", pt.size, (38, 42, 48, 255))
            pbg.alpha_composite(pt)
            canvas.paste(pbg.convert("RGB"), (ox + 284, oy + 96))

        tag = f"{pid[:22]} | {sc:.3f}"
        if info.get("flipped"):
            tag += " F"
        if info.get("method") == "head":
            tag += " H"
        draw.text((ox + 8, oy + 8), tag, fill=color)
        draw.rectangle([ox, oy, ox + cell_w - 1, oy + cell_h - 1], outline=(55, 60, 68), width=1)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out_path)
    print(f"[focus] 校验拼图已保存: {out_path}")
    return out_path
