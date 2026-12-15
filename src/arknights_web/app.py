"""FastAPI 应用：只读 API + 头像静态文件 + 生产模式前端托管。"""

from __future__ import annotations

import io
import os
import re
import threading
import urllib.error
import urllib.parse
import urllib.request

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from PIL import Image

from arknights_db.paths import AVATARS_DIST_DIR, ILLUSTS_CACHE_DIR, ROOT_DIR
from arknights_web import queries, story_queries
from arknights_web.db import connect, connect_stories

WEB_DIST = ROOT_DIR / "web" / "dist"

app = FastAPI(title="明日方舟干员资料库", docs_url="/api/docs", openapi_url="/api/openapi.json")
conn = connect()
story_conn = connect_stories()


def _require_story_db():
    if story_conn is None:
        raise HTTPException(status_code=503, detail="独立剧情库尚未构建，请运行 python -m arknights_db build")
    return story_conn


@app.get("/api/meta")
def meta() -> dict:
    base = queries.get_meta(conn)
    if story_conn is not None:
        base["stories"] = story_queries.get_stories_meta(story_conn)
    return base


@app.get("/api/operators")
def operators() -> list[dict]:
    return queries.list_operators_lite(conn)


@app.get("/api/facets")
def facets() -> dict:
    return queries.get_facets(conn)


@app.get("/api/timeline")
def timeline() -> list[dict]:
    return queries.get_timeline(conn)


@app.get("/api/operators/{char_id}")
def operator_detail(char_id: str) -> dict:
    op = queries.get_operator_detail(conn, char_id)
    if op is None:
        raise HTTPException(status_code=404, detail=f"没有编号为 {char_id} 的干员")
    return op


@app.get("/api/operators/{char_id}/voices")
def operator_voices(char_id: str) -> list[dict]:
    return queries.get_operator_voices(conn, char_id)


@app.get("/api/operators/{char_id}/stories")
def operator_stories(char_id: str) -> list[dict]:
    return story_queries.get_operator_all_stories(_require_story_db(), conn, char_id)


@app.get("/api/search/voices")
def search_voices(
    q: str = Query(..., min_length=1, max_length=50),
    char_id: str | None = None,
    limit: int = Query(30, ge=1, le=100),
    offset: int = Query(0, ge=0),
) -> dict:
    return queries.search_voices(conn, q, char_id=char_id, limit=limit, offset=offset)


@app.get("/api/stories/groups")
def story_groups(entry_type: str | None = None, q: str | None = None) -> list[dict]:
    return story_queries.list_story_groups(_require_story_db(), entry_type=entry_type, q=q)


@app.get("/api/stories/{story_id:path}")
def story_reader(story_id: str) -> dict:
    data = story_queries.get_story_reader(_require_story_db(), conn, story_id)
    if data is None:
        raise HTTPException(status_code=404, detail=f"找不到剧情: {story_id}")
    return data


@app.get("/api/search/stories")
def search_stories(
    q: str = Query(..., min_length=1, max_length=60),
    entry_type: str | None = None,
    char_id: str | None = None,
    limit: int = Query(20, ge=1, le=50),
    offset: int = Query(0, ge=0),
) -> dict:
    return story_queries.search_stories(
        _require_story_db(),
        conn,
        q,
        entry_type=entry_type,
        char_id=char_id,
        limit=limit,
        offset=offset,
    )


_PORTRAIT_ID_RE = re.compile(r"^[A-Za-z0-9_+#@.-]{3,120}$")
_ILLUST_LOCK = threading.Lock()
_ILLUST_UA = "ArknightsDBBuilder/1.0 (local-research; Python)"
_DEFAULT_ILLUST_BASES = (
    "https://cdn.jsdelivr.net/gh/yuanyan3060/ArknightsGameResource@main",
    "https://gcore.jsdelivr.net/gh/yuanyan3060/ArknightsGameResource@main",
    "https://ghfast.top/https://raw.githubusercontent.com/yuanyan3060/ArknightsGameResource/main",
    "https://raw.githubusercontent.com/yuanyan3060/ArknightsGameResource/main",
)


def _get_illust_bases() -> tuple[str, ...]:
    raw = os.environ.get("ARKNIGHTS_ILLUST_BASES", "").strip()
    if raw:
        bases = tuple(b.strip().rstrip("/") for b in raw.split(",") if b.strip())
        if bases:
            return bases
    return _DEFAULT_ILLUST_BASES


def _fetch_bytes(url: str, timeout: int = 12) -> bytes | None:
    req = urllib.request.Request(url, headers={"User-Agent": _ILLUST_UA})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.read()
    except urllib.error.HTTPError as exc:
        if exc.code == 404:
            return None
        raise


def _fetch_resource(rel_path: str) -> bytes | None:
    """按优先级依次从多个镜像站拉取立绘资源；明确 404 直接返回 None。"""
    last_exc: Exception | None = None
    for base in _get_illust_bases():
        url = f"{base}/{rel_path.lstrip('/')}"
        try:
            return _fetch_bytes(url)
        except Exception as exc:
            last_exc = exc
            continue
    if last_exc is not None:
        raise last_exc
    return None


@app.get("/api/illust")
def operator_illust(id: str = Query(..., min_length=3, max_length=120)) -> FileResponse:
    """按需拉取干员立绘/时装立绘原图并缓存为轻量 AVIF。"""
    if not _PORTRAIT_ID_RE.fullmatch(id) or ".." in id:
        raise HTTPException(status_code=400, detail="非法的立绘标识")

    ILLUSTS_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    safe_name = re.sub(r"[^A-Za-z0-9_.-]", "_", id) + "_v2.avif"
    cache_path = ILLUSTS_CACHE_DIR / safe_name

    if not cache_path.exists():
        with _ILLUST_LOCK:
            if not cache_path.exists():
                raw_bytes: bytes | None = None
                try:
                    raw_bytes = _fetch_resource(f"skin/{urllib.parse.quote(f'{id}b', safe='')}.png")
                    if raw_bytes is None:
                        raw_bytes = _fetch_resource(f"portrait/{urllib.parse.quote(id, safe='')}.png")
                except Exception as exc:
                    raise HTTPException(status_code=502, detail=f"拉取立绘失败: {exc}") from exc

                if raw_bytes is None:
                    raise HTTPException(status_code=404, detail=f"未找到立绘资源: {id}")

                img = Image.open(io.BytesIO(raw_bytes))
                if img.mode not in ("RGB", "RGBA"):
                    img = img.convert("RGBA")
                # 自动裁去四周纯透明留白，让干员立绘主体自然居中放大
                bbox = img.getbbox()
                if bbox:
                    img = img.crop(bbox)
                img.thumbnail((1600, 1600), Image.Resampling.LANCZOS)
                tmp_path = cache_path.with_suffix(".tmp.avif")
                img.save(tmp_path, format="AVIF", quality=80)
                tmp_path.replace(cache_path)

    return FileResponse(
        cache_path,
        media_type="image/avif",
        headers={"Cache-Control": "public, max-age=2592000"},
    )


class CachedStatic(StaticFiles):
    """头像文件名稳定，给长缓存。"""

    async def get_response(self, path, scope):  # type: ignore[override]
        resp = await super().get_response(path, scope)
        resp.headers["Cache-Control"] = "public, max-age=604800"
        return resp


if AVATARS_DIST_DIR.exists():
    app.mount("/avatars", CachedStatic(directory=AVATARS_DIST_DIR), name="avatars")

if WEB_DIST.exists():
    app.mount("/assets", StaticFiles(directory=WEB_DIST / "assets"), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str) -> FileResponse:
        candidate = WEB_DIST / full_path
        if full_path and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(WEB_DIST / "index.html")
