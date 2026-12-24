"""FastAPI 应用：只读 API + 头像静态文件 + 生产模式前端托管。"""

from __future__ import annotations

import hashlib
import json
import os
import re
import threading
import urllib.error
import urllib.parse
import urllib.request

from fastapi import FastAPI, HTTPException, Query, Request, Response
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from arknights_db.paths import (
    AVATARS_DIST_DIR,
    DIST_DIR,
    ILLUSTS_RAW_CACHE_DIR,
    ROOT_DIR,
    STORIES_DB_PATH,
    VOICES_AUDIO_CACHE_DIR,
)
from arknights_web import queries, story_queries
from arknights_web.db import connect, connect_stories

WEB_DIST = ROOT_DIR / "web" / "dist"
MAIN_DB_PATH = DIST_DIR / "arknights.sqlite"

app = FastAPI(title="明日方舟干员资料库", docs_url="/api/docs", openapi_url="/api/openapi.json")
app.add_middleware(GZipMiddleware, minimum_size=500)
conn = connect()
story_conn = connect_stories()

_DB_LOCK = threading.Lock()
_CACHE_LOCK = threading.Lock()
_CACHE_VERSION: tuple[int, int, int, int] | None = None
_DB_FINGERPRINT: str | None = None
_JSON_CACHE: dict[str, bytes] = {}


def _stat_pair(path) -> tuple[int, int]:
    if not path.exists():
        return (0, 0)
    st = path.stat()
    return (st.st_mtime_ns, st.st_size)


def _ensure_cache_fresh() -> str:
    """基于主库与剧情库文件 stat 自动刷新进程内只读缓存，并生成稳定指纹 ETag。"""
    global _CACHE_VERSION, _DB_FINGERPRINT
    ver = (*_stat_pair(MAIN_DB_PATH), *_stat_pair(STORIES_DB_PATH))
    if _CACHE_VERSION == ver and _DB_FINGERPRINT is not None:
        return _DB_FINGERPRINT
    with _CACHE_LOCK:
        if _CACHE_VERSION == ver and _DB_FINGERPRINT is not None:
            return _DB_FINGERPRINT
        _JSON_CACHE.clear()
        with _DB_LOCK:
            meta_info = queries.get_meta(conn)
        raw = (
            f"{meta_info.get('total_records')}:{meta_info.get('unique_operators')}:"
            f"{meta_info.get('latest_release')}:{meta_info.get('voice_lines')}:{ver}"
        )
        _DB_FINGERPRINT = hashlib.sha1(raw.encode("utf-8")).hexdigest()[:16]
        _CACHE_VERSION = ver
        return _DB_FINGERPRINT


def _get_db_etag(scope: str) -> str:
    return f'"{scope}-{_ensure_cache_fresh()}"'


def _etag_matches(if_none_match: str | None, etag: str) -> bool:
    if not if_none_match:
        return False
    target = etag.strip().strip('"').removesuffix("-gzip")
    for part in if_none_match.split(","):
        token = part.strip()
        if token == "*":
            return True
        if token.startswith("W/"):
            token = token[2:].strip()
        token = token.strip('"').removesuffix("-gzip")
        if token == target:
            return True
    return False


def _cached_json_response(request: Request, scope: str, payload_fn) -> Response:
    """只读聚合接口统一响应：进程内字节缓存 + ETag 304 协商，避免高频扫库与重复序列化。"""
    etag = _get_db_etag(scope)
    headers = {"ETag": etag, "Cache-Control": "no-cache"}
    if _etag_matches(request.headers.get("if-none-match"), etag):
        return Response(status_code=304, headers=headers)
    raw = _JSON_CACHE.get(scope)
    if raw is None:
        with _CACHE_LOCK:
            raw = _JSON_CACHE.get(scope)
            if raw is None:
                with _DB_LOCK:
                    data = payload_fn()
                raw = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
                _JSON_CACHE[scope] = raw
    return Response(content=raw, media_type="application/json; charset=utf-8", headers=headers)


def _require_story_db():
    if story_conn is None:
        raise HTTPException(status_code=503, detail="独立剧情库尚未构建，请运行 python -m arknights_db build")
    return story_conn


def _build_meta() -> dict:
    base = queries.get_meta(conn)
    if story_conn is not None:
        base["stories"] = story_queries.get_stories_meta(story_conn)
    return base


@app.get("/api/meta")
def meta(request: Request) -> Response:
    return _cached_json_response(request, "meta", _build_meta)


@app.get("/api/operators")
def operators(request: Request) -> Response:
    return _cached_json_response(request, "ops", lambda: queries.list_operators_lite(conn))


@app.get("/api/facets")
def facets(request: Request) -> Response:
    return _cached_json_response(request, "facets", lambda: queries.get_facets(conn))


@app.get("/api/timeline")
def timeline(request: Request) -> Response:
    return _cached_json_response(request, "timeline", lambda: queries.get_timeline(conn))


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


@app.get("/api/voices/titles")
def voice_titles(request: Request) -> Response:
    return _cached_json_response(request, "voice_titles", lambda: queries.list_voice_titles(conn))


@app.get("/api/search/voices")
def search_voices(
    q: str = Query("", max_length=50),
    voice_title: list[str] | None = Query(None),
    char_id: str | None = None,
    limit: int = Query(30, ge=1, le=100),
    offset: int = Query(0, ge=0),
) -> dict:
    return queries.search_voices(
        conn,
        q=q,
        voice_titles=voice_title,
        char_id=char_id,
        limit=limit,
        offset=offset,
    )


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
_ILLUST_LOCKS_GUARD = threading.Lock()
_ILLUST_LOCKS: dict[str, threading.Lock] = {}
_PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
_ILLUST_UA = "ArknightsDBBuilder/1.0 (local-research; Python)"
_DEFAULT_ILLUST_BASES = (
    "https://cdn.jsdelivr.net/gh/yuanyan3060/ArknightsGameResource@main",
    "https://gcore.jsdelivr.net/gh/yuanyan3060/ArknightsGameResource@main",
    "https://ghfast.top/https://raw.githubusercontent.com/yuanyan3060/ArknightsGameResource/main",
    "https://raw.githubusercontent.com/yuanyan3060/ArknightsGameResource/main",
)


def _get_illust_lock(key: str) -> threading.Lock:
    with _ILLUST_LOCKS_GUARD:
        lock = _ILLUST_LOCKS.get(key)
        if lock is None:
            lock = threading.Lock()
            _ILLUST_LOCKS[key] = lock
        return lock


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


def _sanitize_download_filename(raw_name: str | None, fallback: str) -> str:
    candidate = (raw_name or "").replace("\\", "/").split("/")[-1].strip()
    candidate = re.sub(r'[\r\n\t\x00-\x1f"<>:|?*]+', "_", candidate).strip(" .")
    if not candidate:
        candidate = fallback
    if not candidate.lower().endswith(".png"):
        candidate = f"{candidate}.png"
    return candidate[:120]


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
def operator_illust(
    id: str = Query(..., min_length=3, max_length=120),
    quality: str | None = Query(None, pattern="^(preview|raw)$"),
    download: bool = Query(False),
    filename: str | None = Query(None, max_length=120),
) -> FileResponse:
    """按需返回干员立绘/时装官方原样无损原图 (PNG)。保留可选 quality 参数兼容旧链接。"""
    del quality
    if not _PORTRAIT_ID_RE.fullmatch(id) or ".." in id:
        raise HTTPException(status_code=400, detail="非法的立绘标识")

    safe_name = re.sub(r"[^A-Za-z0-9_.-]", "_", id)
    raw_cache_path = ILLUSTS_RAW_CACHE_DIR / f"{safe_name}.png"
    lock = _get_illust_lock(safe_name)

    ILLUSTS_RAW_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    if not raw_cache_path.exists():
        with lock:
            if not raw_cache_path.exists():
                raw_bytes: bytes | None = None
                try:
                    raw_bytes = _fetch_resource(f"skin/{urllib.parse.quote(f'{id}b', safe='')}.png")
                    if raw_bytes is None:
                        raw_bytes = _fetch_resource(f"portrait/{urllib.parse.quote(id, safe='')}.png")
                except Exception as exc:
                    raise HTTPException(status_code=502, detail=f"拉取原图失败: {exc}") from exc

                if raw_bytes is None:
                    raise HTTPException(status_code=404, detail=f"未找到立绘资源: {id}")
                if not _is_valid_image_bytes(raw_bytes):
                    raise HTTPException(status_code=502, detail=f"上游返回无效图片数据: {id}")

                tmp_path = raw_cache_path.with_suffix(".tmp.png")
                tmp_path.write_bytes(raw_bytes)
                tmp_path.replace(raw_cache_path)

    headers = {"Cache-Control": "public, max-age=2592000"}
    if download:
        clean_name = _sanitize_download_filename(filename, f"{safe_name}.png")
        quoted_name = urllib.parse.quote(clean_name, safe="")
        headers["Content-Disposition"] = f"attachment; filename=\"illust.png\"; filename*=UTF-8''{quoted_name}"
    return FileResponse(raw_cache_path, media_type="image/png", headers=headers)


_VOICE_FOLDER_RE = re.compile(r"^(voice_cn|voice|voice_en|voice_kr|voice_custom)$")
_VOICE_WORD_KEY_RE = re.compile(r"^[A-Za-z0-9_#]{3,90}$")
_VOICE_ID_RE = re.compile(r"^[A-Za-z0-9_]{2,40}$")
_VOICE_LOCKS_GUARD = threading.Lock()
_VOICE_LOCKS: dict[str, threading.Lock] = {}
_DEFAULT_VOICE_BASES = ("https://torappu.prts.wiki/assets/audio",)


def _get_voice_lock(key: str) -> threading.Lock:
    with _VOICE_LOCKS_GUARD:
        lock = _VOICE_LOCKS.get(key)
        if lock is None:
            lock = threading.Lock()
            _VOICE_LOCKS[key] = lock
        return lock


def _get_voice_bases() -> tuple[str, ...]:
    raw = os.environ.get("ARKNIGHTS_VOICE_BASES", "").strip()
    if raw:
        bases = tuple(b.strip().rstrip("/") for b in raw.split(",") if b.strip())
        if bases:
            return bases
    return _DEFAULT_VOICE_BASES


def _is_valid_audio_bytes(data: bytes) -> bool:
    if len(data) < 256:
        return False
    if data[:3] == b"ID3":
        return True
    if data[0] == 0xFF and (data[1] & 0xE0) == 0xE0:
        return True
    if data[:4] == b"OggS":
        return True
    if data[:4] == b"RIFF":
        return True
    return False


def _fetch_voice_bytes(rel_path: str) -> bytes | None:
    last_exc: Exception | None = None
    for base in _get_voice_bases():
        url = f"{base}/{rel_path.lstrip('/')}"
        try:
            return _fetch_bytes(url, timeout=15)
        except Exception as exc:
            last_exc = exc
            continue
    if last_exc is not None:
        raise last_exc
    return None


@app.get("/api/voice")
def operator_voice_audio(
    folder: str = Query(..., min_length=4, max_length=20),
    word_key: str = Query(..., min_length=3, max_length=90),
    voice_id: str = Query(..., min_length=2, max_length=40),
) -> FileResponse:
    """按需代理并缓存干员语音 MP3（FileResponse 原生支持 HTTP Range 拖动进度条）。"""
    if not _VOICE_FOLDER_RE.fullmatch(folder):
        raise HTTPException(status_code=400, detail="非法的语音目录标识")
    if not _VOICE_WORD_KEY_RE.fullmatch(word_key) or ".." in word_key:
        raise HTTPException(status_code=400, detail="非法的语音包标识")
    if not _VOICE_ID_RE.fullmatch(voice_id) or ".." in voice_id:
        raise HTTPException(status_code=400, detail="非法的语音编号")

    norm_key = word_key.lower().replace("#", "__")
    norm_vid = voice_id.lower()
    cache_path = VOICES_AUDIO_CACHE_DIR / folder / norm_key / f"{norm_vid}.mp3"
    lock = _get_voice_lock(f"{folder}:{norm_key}:{norm_vid}")

    if not cache_path.exists():
        with lock:
            if not cache_path.exists():
                rel_path = f"{folder}/{norm_key}/{norm_vid}.mp3"
                try:
                    raw_bytes = _fetch_voice_bytes(rel_path)
                except Exception as exc:
                    raise HTTPException(status_code=502, detail=f"拉取语音资源失败: {exc}") from exc

                if raw_bytes is None:
                    raise HTTPException(status_code=404, detail=f"未找到对应语音音频: {rel_path}")
                if not _is_valid_audio_bytes(raw_bytes):
                    raise HTTPException(status_code=502, detail=f"上游返回无效音频数据: {rel_path}")

                cache_path.parent.mkdir(parents=True, exist_ok=True)
                tmp_path = cache_path.with_suffix(".tmp.mp3")
                tmp_path.write_bytes(raw_bytes)
                tmp_path.replace(cache_path)

    return FileResponse(
        cache_path,
        media_type="audio/mpeg",
        headers={"Cache-Control": "public, max-age=2592000"},
    )


class CachedStatic(StaticFiles):
    """带可配置 Cache-Control 的静态资源目录。"""

    def __init__(self, *args, cache_control: str = "public, max-age=604800", **kwargs):
        super().__init__(*args, **kwargs)
        self._cache_control = cache_control

    async def get_response(self, path, scope):  # type: ignore[override]
        resp = await super().get_response(path, scope)
        if resp.status_code == 200:
            resp.headers["Cache-Control"] = self._cache_control
        return resp


if AVATARS_DIST_DIR.exists():
    app.mount("/avatars", CachedStatic(directory=AVATARS_DIST_DIR, cache_control="public, max-age=604800"), name="avatars")

if WEB_DIST.exists():
    app.mount(
        "/assets",
        CachedStatic(directory=WEB_DIST / "assets", cache_control="public, max-age=31536000, immutable"),
        name="assets",
    )

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str) -> FileResponse:
        candidate = WEB_DIST / full_path
        if full_path and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(WEB_DIST / "index.html", headers={"Cache-Control": "no-cache"})
