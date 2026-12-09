"""FastAPI 应用：只读 API + 头像静态文件 + 生产模式前端托管。"""

from __future__ import annotations

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from arknights_db.paths import AVATARS_DIST_DIR, ROOT_DIR
from arknights_web import queries
from arknights_web.db import connect

WEB_DIST = ROOT_DIR / "web" / "dist"

app = FastAPI(title="明日方舟干员资料库", docs_url="/api/docs", openapi_url="/api/openapi.json")
conn = connect()


@app.get("/api/meta")
def meta() -> dict:
    return queries.get_meta(conn)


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


@app.get("/api/search/voices")
def search_voices(
    q: str = Query(..., min_length=1, max_length=50),
    char_id: str | None = None,
    limit: int = Query(30, ge=1, le=100),
    offset: int = Query(0, ge=0),
) -> dict:
    return queries.search_voices(conn, q, char_id=char_id, limit=limit, offset=offset)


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
