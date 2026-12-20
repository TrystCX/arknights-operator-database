"""Web 查询层单元测试（直接调用 queries，基于已构建的 dist/arknights.sqlite）。"""

from __future__ import annotations

import asyncio
import gzip
import json
import unittest

from arknights_web import app as web_app
from arknights_web import queries
from arknights_web.db import connect


def _asgi_get(path: str, headers: dict[str, str] | None = None) -> tuple[int, dict[str, str], bytes]:
    raw_headers = [(k.lower().encode("latin-1"), v.encode("latin-1")) for k, v in (headers or {}).items()]
    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "GET",
        "scheme": "http",
        "path": path,
        "raw_path": path.encode("utf-8"),
        "query_string": b"",
        "headers": raw_headers,
        "client": ("127.0.0.1", 0),
        "server": ("127.0.0.1", 8000),
    }
    status_code = 500
    resp_headers: dict[str, str] = {}
    chunks: list[bytes] = []

    async def receive() -> dict:
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message: dict) -> None:
        nonlocal status_code, resp_headers
        if message["type"] == "http.response.start":
            status_code = message["status"]
            resp_headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in message.get("headers", [])}
        elif message["type"] == "http.response.body":
            chunks.append(message.get("body", b""))

    asyncio.run(web_app.app(scope, receive, send))
    return status_code, resp_headers, b"".join(chunks)


class TestWebQueries(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.conn = connect()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.conn.close()

    def test_lite_list(self) -> None:
        ops = queries.list_operators_lite(self.conn)
        self.assertEqual(len(ops), queries.get_meta(self.conn)["total_records"])
        self.assertIsInstance(ops[0]["tags"], list)
        self.assertIsInstance(ops[0]["is_collab"], bool)

    def test_facets_counts_sum(self) -> None:
        facets = queries.get_facets(self.conn)
        total = queries.get_meta(self.conn)["total_records"]
        self.assertEqual(sum(f["count"] for f in facets["rarity_num"]), total)
        self.assertEqual(sum(f["count"] for f in facets["profession"]), total)

    def test_amiya_detail_related_forms(self) -> None:
        op = queries.get_operator_detail(self.conn, "char_002_amiya")
        self.assertIsNotNone(op)
        related_ids = {r["char_id"] for r in op["related"]}
        self.assertTrue({"char_1001_amiya2", "char_1037_amiya3"} <= related_ids)
        self.assertTrue(op["skills"])

    def test_unknown_operator(self) -> None:
        self.assertIsNone(queries.get_operator_detail(self.conn, "char_000_nobody"))

    def test_voice_search_fts_and_like(self) -> None:
        res = queries.search_voices(self.conn, q="罗德岛")
        self.assertGreater(res["total"], 20)
        self.assertIn("\u0001罗德岛\u0002", res["items"][0]["text"])
        short = queries.search_voices(self.conn, q="博士")
        self.assertGreater(short["total"], 100)
        self.assertIn("\u0001博士\u0002", short["items"][0]["text"])

    def test_voice_title_filter_and_dedup_variants(self) -> None:
        titles = queries.list_voice_titles(self.conn)
        title_names = {t["voice_title"] for t in titles}
        self.assertIn("新年祝福", title_names)
        self.assertIn("生日", title_names)

        ny_res = queries.search_voices(self.conn, voice_titles=["新年祝福"], limit=100)
        self.assertGreater(ny_res["total"], 400)
        seen_keys = {(it["char_id"], it["voice_title"]) for it in ny_res["items"]}
        self.assertEqual(len(seen_keys), len(ny_res["items"]))

        fengnian = queries.search_voices(self.conn, q="丰年", limit=20)
        shu_hits = [it for it in fengnian["items"] if it["char_id"] == "char_2025_shu" and it["voice_title"] == "新年祝福"]
        self.assertEqual(len(shu_hits), 1)
        self.assertTrue(shu_hits[0].get("variants"))

    def test_timeline_and_main_story_person_merge(self) -> None:
        tl = queries.get_timeline(self.conn)
        self.assertGreaterEqual(len(tl), 110)
        self.assertEqual(tl[0]["release_date"], "2019-04-30")
        self.assertTrue(tl[0]["rep_operators"])

        # 逻各斯通过 avg_npc 映射后应命中主线登场
        logos = queries.get_operator_detail(self.conn, "char_4133_logos")
        self.assertIsNotNone(logos)
        self.assertTrue(logos["main_story_appeared"])
        self.assertTrue(logos["story_appearances"])

        # 异格与本体共享主线登场记录（例如 W 与 维什戴尔，陈 与 假日威龙陈）
        w = queries.get_operator_detail(self.conn, "char_113_cqbw")
        wis = queries.get_operator_detail(self.conn, "char_1035_wisdel")
        self.assertTrue(w["main_story_appeared"])
        self.assertEqual(w["main_story_chapters"], wis["main_story_chapters"])

        # 剧情真名/别称写入主库用于搜索：如 银灰 含 恩希欧迪斯，白铁 含 费斯特 且命中主线
        lite_by_id = {op["char_id"]: op for op in queries.list_operators_lite(self.conn)}
        self.assertIn("恩希欧迪斯", lite_by_id["char_172_svrash"]["aliases"])
        self.assertIn("费斯特", lite_by_id["char_4072_ironmn"]["aliases"])
        self.assertTrue(lite_by_id["char_4072_ironmn"]["main_story_appeared"])

        # 皮肤数、品牌系列与卫戍协议 5 期字段校验
        self.assertEqual(lite_by_id["char_002_amiya"]["skin_count"], 6)
        self.assertEqual(lite_by_id["char_172_svrash"]["skin_count"], 3)
        self.assertIn("珊瑚海岸", lite_by_id["char_172_svrash"]["skin_brands"])
        self.assertTrue(lite_by_id["char_172_svrash"]["garrison_appeared"])
        self.assertIn("一期(2024初版)", lite_by_id["char_172_svrash"]["garrison_phases"])

        sv_detail = queries.get_operator_detail(self.conn, "char_172_svrash")
        self.assertIsNotNone(sv_detail)
        self.assertGreaterEqual(len(sv_detail["default_illusts"]), 2)
        self.assertEqual(len(sv_detail["skins"]), 3)

        facets = queries.get_facets(self.conn)
        self.assertEqual(len(facets["garrison_phases"]), 5)
        self.assertEqual(sum(x["count"] for x in facets["skin_count"]), len(lite_by_id))
        self.assertEqual(sum(x["count"] for x in facets["anti_air_type"]), len(lite_by_id))
        self.assertIn("物理伤害", {x["value"] for x in facets["damage_types"]})
        self.assertEqual(lite_by_id["char_010_chen"]["anti_air_type"], "条件对空索敌")
        self.assertEqual(lite_by_id["char_010_chen"]["damage_types"], ["物理伤害", "法术伤害"])
        self.assertEqual(lite_by_id["char_4064_mlynar"]["damage_types"], ["物理伤害", "真实伤害"])
        self.assertEqual(lite_by_id["char_1012_skadi2"]["anti_air_type"], "仅对空造成伤害（非直接索敌）")

        # 精确拆分：真限定(27)、限定陪跑(55)、联动(29)、四大限定系列、统一活动赠送与剧情登场
        true_limited = [op for op in lite_by_id.values() if op["is_limited"]]
        companions = [op for op in lite_by_id.values() if op["is_limited_companion"]]
        collabs = [op for op in lite_by_id.values() if op["is_collab"]]
        self.assertEqual(len(true_limited), 27)
        self.assertEqual(len(companions), 55)
        self.assertEqual(len(collabs), 29)
        self.assertTrue(lite_by_id["char_003_kalts"]["is_limited_companion"])
        self.assertFalse(lite_by_id["char_003_kalts"]["is_limited"])
        self.assertEqual(lite_by_id["char_003_kalts"]["limited_series"], "周年限定")
        self.assertFalse(lite_by_id["char_4019_ncdeer"]["is_limited"])
        self.assertTrue(lite_by_id["char_4019_ncdeer"]["is_collab"])
        for op in lite_by_id.values():
            self.assertNotIn("记录修复奖励", op["acq_tier2_list"])
            self.assertTrue(op["release_activity_type"])
        self.assertIn("主线剧情", lite_by_id["char_002_amiya"]["story_types"])
        self.assertIn("孤星", lite_by_id["char_249_mlyss"]["story_groups"])

        # tags 不含空字符串
        for op in queries.list_operators_lite(self.conn):
            self.assertNotIn("", op["tags"])

        # 新增轻量分面字段（max_pot_block / cost_bounds / flag / story_groups）
        self.assertEqual(sum(x["count"] for x in facets["max_pot_block"]), len(lite_by_id))
        self.assertIn("cost_bounds", facets)
        self.assertLessEqual(facets["cost_bounds"]["min"], facets["cost_bounds"]["max"])
        self.assertGreaterEqual(len(facets["flag"]), 6)
        self.assertGreater(len(facets["story_groups"]), 10)

    def test_http_gzip_etag_and_cache_headers(self) -> None:
        status, headers, body = _asgi_get("/api/operators", {"Accept-Encoding": "gzip"})
        self.assertEqual(status, 200)
        self.assertEqual(headers.get("content-encoding"), "gzip")
        self.assertEqual(headers.get("cache-control"), "no-cache")
        etag = headers.get("etag")
        self.assertTrue(etag)
        parsed = json.loads(gzip.decompress(body).decode("utf-8"))
        self.assertIsInstance(parsed, list)
        self.assertGreater(len(parsed), 400)

        for ep in ("/api/operators", "/api/facets", "/api/timeline"):
            st1, h1, _ = _asgi_get(ep, {"Accept-Encoding": "gzip"})
            self.assertEqual(st1, 200)
            st304, _, b304 = _asgi_get(ep, {"If-None-Match": h1["etag"]})
            self.assertEqual(st304, 304)
            self.assertEqual(b304, b"")

        if (web_app.WEB_DIST / "index.html").exists():
            resp_html = web_app.spa("")
            self.assertEqual(resp_html.headers.get("cache-control"), "no-cache")
            js_files = list((web_app.WEB_DIST / "assets").glob("index-*.js"))
            if js_files:
                static_assets = web_app.CachedStatic(
                    directory=web_app.WEB_DIST / "assets",
                    cache_control="public, max-age=31536000, immutable",
                )
                resp_js = asyncio.run(
                    static_assets.get_response(js_files[0].name, {"type": "http", "method": "GET", "headers": []}),
                )
                self.assertEqual(resp_js.status_code, 200)
                self.assertEqual(resp_js.headers.get("cache-control"), "public, max-age=31536000, immutable")


if __name__ == "__main__":
    unittest.main()
