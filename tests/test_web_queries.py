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

        # 皮肤数、品牌系列与卫戍协议 5 期字段校验（含阿米娅新时装「溶溶月」共 7 套）
        self.assertEqual(lite_by_id["char_002_amiya"]["skin_count"], 7)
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

        # 新增轻量分面字段（max_pot_block / cost_bounds / flag / story_groups / module_count）
        self.assertEqual(sum(x["count"] for x in facets["max_pot_block"]), len(lite_by_id))
        self.assertEqual(sum(x["count"] for x in facets["module_count"]), len(lite_by_id))
        self.assertIn("cost_bounds", facets)
        self.assertLessEqual(facets["cost_bounds"]["min"], facets["cost_bounds"]["max"])
        self.assertGreaterEqual(len(facets["flag"]), 6)
        self.assertGreater(len(facets["story_groups"]), 10)

    def test_combat_profile_talents_skills_and_modules(self) -> None:
        # 1) 全库可见天赋严格 <= 2，隐藏占位天赋已过滤
        rows = self.conn.execute("SELECT char_id, talents_json FROM operator_details").fetchall()
        for cid, tjson in rows:
            talents = json.loads(tjson)
            self.assertLessEqual(len(talents), 2, f"{cid} 天赋数量超过 2: {len(talents)}")
        svash2 = queries.get_operator_detail(self.conn, "char_1045_svash2")
        self.assertIsNotNone(svash2)
        self.assertEqual(len(svash2["talents"]), 2)
        whitw2 = queries.get_operator_detail(self.conn, "char_1038_whitw2")
        self.assertIsNotNone(whitw2)
        self.assertEqual(len(whitw2["talents"]), 2)

        # 2) 陈双模组含 3 阶段完整战斗数据、技能 10 级与中文类型标签、战斗曲线
        chen = queries.get_operator_detail(self.conn, "char_010_chen")
        self.assertIsNotNone(chen)
        self.assertEqual(chen["module_count"], len(chen["modules"]))
        self.assertGreaterEqual(len(chen["modules"]), 2)
        mod_codes = {m["type_name"] for m in chen["modules"]}
        self.assertTrue({"SWO-X", "SWO-Y"} <= mod_codes)
        for m in chen["modules"]:
            self.assertEqual(len(m["stages"]), 3)
            self.assertTrue(m["missions"])
            self.assertTrue(m["stages"][0]["attributes"])
            self.assertTrue(m["stages"][0]["trait_effects"])
        self.assertEqual(len(chen["combat"]["phases"]), 3)
        self.assertTrue(chen["combat"]["ranges"])
        self.assertTrue(chen["skills"])
        self.assertEqual(chen["skills"][0]["max_level"], 10)
        self.assertEqual(len(chen["skills"][0]["levels"]), 10)
        self.assertTrue(chen["skills"][0]["sp_type_label"])
        self.assertTrue(chen["skills"][0]["skill_type_label"])

        # 3) 夜莺模组捕获攻击范围扩展 y-3
        cg = queries.get_operator_detail(self.conn, "char_179_cgbird")
        self.assertIsNotNone(cg)
        cg_x = next(m for m in cg["modules"] if m["equip_id"] == "uniequip_002_cgbird")
        self.assertEqual(cg_x["stages"][0]["range_override_id"], "y-3")
        self.assertIn("y-3", cg["combat"]["ranges"])

        # 4) 鞭刃模组捕获新增第二天赋 (talent_index == -1)
        sophia = queries.get_operator_detail(self.conn, "char_265_sophia")
        self.assertIsNotNone(sophia)
        self.assertEqual(len(sophia["talents"]), 1)
        sp_mod = next(m for m in sophia["modules"] if m["equip_id"] == "uniequip_002_sophia")
        self.assertTrue(any(e["talent_index"] == -1 for e in sp_mod["stages"][1]["talent_effects"]))

        # 5) 迷迭香 ISW-α 特限模组标记准确
        rosmon = queries.get_operator_detail(self.conn, "char_391_rosmon")
        self.assertIsNotNone(rosmon)
        ros_sp = next(m for m in rosmon["modules"] if m["equip_id"] == "uniequip_003_rosmon")
        self.assertTrue(ros_sp["is_special"])
        self.assertEqual(ros_sp["type_name"], "ISW-α")

        # 6) 宴动态分支特性不含未替换占位符
        utage = queries.get_operator_detail(self.conn, "char_337_utage")
        self.assertIsNotNone(utage)
        for tc in utage["combat"]["trait_candidates"]:
            self.assertNotIn("{value}", tc["description"])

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

    def test_illust_focus_injection_and_raw_download(self) -> None:
        import tempfile
        from pathlib import Path
        from unittest.mock import patch

        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            focus_file = tmp_dir / "illust_focus.json"
            focus_file.write_text(
                json.dumps(
                    {
                        "version": 2,
                        "min_score": 0.68,
                        "items": {
                            "char_249_mlyss_2": {
                                "x": 0.618,
                                "y": 0.264,
                                "w": 0.089,
                                "h": 0.19,
                                "cy0": 0.0038,
                                "cy1": 0.9992,
                                "score": 0.8167,
                                "iw": 2496,
                                "ih": 2359,
                            },
                            "char_249_mlyss_1": {
                                "x": 0.34,
                                "y": -0.01,
                                "w": 0.32,
                                "h": 0.34,
                                "cy0": 0.0073,
                                "cy1": 0.9922,
                                "score": 0.42,
                                "iw": 2048,
                                "ih": 2048,
                            },
                        },
                    }
                ),
                encoding="utf-8",
            )
            with patch.object(queries, "ILLUST_FOCUS_PATH", focus_file):
                queries._FOCUS_CACHE_KEY = None
                op = queries.get_operator_detail(self.conn, "char_249_mlyss")
                self.assertIsNotNone(op)
                by_pid = {it["portrait_id"]: it for it in op["default_illusts"]}
                self.assertEqual(
                    by_pid["char_249_mlyss_2"]["focus"],
                    {"x": 0.618, "y": 0.264, "w": 0.089, "h": 0.19, "cy0": 0.0038, "cy1": 0.9992},
                )
                self.assertNotIn("focus", by_pid["char_249_mlyss_1"])
            queries._FOCUS_CACHE_KEY = None

            raw_dir = tmp_dir / "illusts_raw"
            raw_dir.mkdir(parents=True, exist_ok=True)
            fake_png = b"\x89PNG\r\n\x1a\n" + b"0" * 64
            (raw_dir / "char_249_mlyss_2.png").write_bytes(fake_png)
            with patch.object(web_app, "ILLUSTS_RAW_CACHE_DIR", raw_dir):
                resp_default = web_app.operator_illust(
                    id="char_249_mlyss_2",
                    quality=None,
                    download=False,
                    filename=None,
                )
                self.assertEqual(resp_default.media_type, "image/png")
                self.assertEqual(Path(resp_default.path).read_bytes(), fake_png)

                resp_compat = web_app.operator_illust(
                    id="char_249_mlyss_2",
                    quality="preview",
                    download=False,
                    filename=None,
                )
                self.assertEqual(resp_compat.media_type, "image/png")
                self.assertEqual(Path(resp_compat.path).read_bytes(), fake_png)

                resp = web_app.operator_illust(
                    id="char_249_mlyss_2",
                    quality="raw",
                    download=True,
                    filename="缪尔赛思_精英二立绘.png",
                )
                self.assertEqual(resp.media_type, "image/png")
                cd = resp.headers.get("content-disposition", "")
                self.assertIn("attachment;", cd)
                self.assertIn("filename*=UTF-8''", cd)
                self.assertEqual(Path(resp.path).read_bytes(), fake_png)

    def test_voice_packs_nicknames_and_audio_range(self) -> None:
        import tempfile
        from pathlib import Path
        from unittest.mock import patch

        # 1) 社区昵称已合并到轻量列表（用于定向搜索）
        lite_by_id = {op["char_id"]: op for op in queries.list_operators_lite(self.conn)}
        self.assertIn("小羊", lite_by_id["char_180_amgoat"]["aliases"])
        self.assertIn("42", lite_by_id["char_350_surtr"]["aliases"])
        self.assertIn("水陈", lite_by_id["char_1013_chen2"]["aliases"])

        # 2) voice_packs 覆盖普通/方言/意语/联动/定制时装干员
        amiya = queries.get_operator_detail(self.conn, "char_002_amiya")
        self.assertTrue(amiya["voice_packs"])
        self.assertEqual(amiya["voice_packs"][0]["langs"][0]["audio_folder"], "voice_cn")

        chen = queries.get_operator_detail(self.conn, "char_010_chen")
        chen_langs = {l["lang"]: l for l in chen["voice_packs"][0]["langs"]}
        self.assertEqual(chen_langs["CN_TOPOLECT"]["audio_folder"], "voice_custom")
        self.assertEqual(chen_langs["CN_TOPOLECT"]["word_key"], "char_010_chen_CN_TOPOLECT")

        tx2 = queries.get_operator_detail(self.conn, "char_1028_texas2")
        tx2_langs = {l["lang"]: l for l in tx2["voice_packs"][0]["langs"]}
        self.assertEqual(tx2_langs["ITA"]["audio_folder"], "voice_custom")

        ash = queries.get_operator_detail(self.conn, "char_456_ash")
        self.assertEqual(ash["voice_packs"][0]["langs"][0]["audio_folder"], "voice")

        ncdeer = queries.get_operator_detail(self.conn, "char_4019_ncdeer")
        self.assertEqual(ncdeer["voice_packs"][0]["langs"][0]["audio_folder"], "voice_cn")

        w_op = queries.get_operator_detail(self.conn, "char_113_cqbw")
        self.assertGreaterEqual(len(w_op["voice_packs"]), 2)
        self.assertTrue(any(not p["is_default"] for p in w_op["voice_packs"]))

        mudrok = queries.get_operator_detail(self.conn, "char_311_mudrok")
        self.assertGreaterEqual(len(mudrok["voice_packs"]), 2)

        # 3) /api/voice 参数校验与 Range 拖动支持
        st_bad, _, _ = _asgi_get("/api/voice")
        self.assertEqual(st_bad, 422)
        with self.assertRaises(web_app.HTTPException) as ctx:
            web_app.operator_voice_audio(folder="bad_dir", word_key="char_002_amiya", voice_id="CN_001")
        self.assertEqual(ctx.exception.status_code, 400)
        with self.assertRaises(web_app.HTTPException) as ctx2:
            web_app.operator_voice_audio(folder="voice_cn", word_key="../etc/passwd", voice_id="CN_001")
        self.assertEqual(ctx2.exception.status_code, 400)

        with tempfile.TemporaryDirectory() as tmp:
            audio_dir = Path(tmp) / "voice_cn" / "char_002_amiya"
            audio_dir.mkdir(parents=True, exist_ok=True)
            fake_mp3 = b"ID3" + b"\x04\x00\x00\x00\x00\x00\x00" + b"\x00" * 512
            (audio_dir / "cn_001.mp3").write_bytes(fake_mp3)

            with patch.object(web_app, "VOICES_AUDIO_CACHE_DIR", Path(tmp)):
                # 使用完整 ASGI 查询串验证 HTTP 200 与 Range 206（Starlette FileResponse 需提供真实 http.disconnect 通道）
                scope = {
                    "type": "http",
                    "asgi": {"version": "3.0"},
                    "http_version": "1.1",
                    "method": "GET",
                    "scheme": "http",
                    "path": "/api/voice",
                    "raw_path": b"/api/voice",
                    "query_string": b"folder=voice_cn&word_key=char_002_amiya&voice_id=CN_001",
                    "headers": [],
                    "client": ("127.0.0.1", 0),
                    "server": ("127.0.0.1", 8000),
                }
                res_status = 0
                res_headers: dict[str, str] = {}
                chunks: list[bytes] = []

                async def run_asgi(sc: dict) -> tuple[int, dict[str, str], bytes]:
                    st = 0
                    hd: dict[str, str] = {}
                    body_chunks: list[bytes] = []
                    sent_req = False
                    done_event = asyncio.Event()

                    async def recv():
                        nonlocal sent_req
                        if not sent_req:
                            sent_req = True
                            return {"type": "http.request", "body": b"", "more_body": False}
                        await done_event.wait()
                        return {"type": "http.disconnect"}

                    async def send(msg):
                        nonlocal st, hd
                        if msg["type"] == "http.response.start":
                            st = msg["status"]
                            hd = {k.decode().lower(): v.decode() for k, v in msg.get("headers", [])}
                        elif msg["type"] == "http.response.body":
                            body_chunks.append(msg.get("body", b""))
                            if not msg.get("more_body", False):
                                done_event.set()

                    await web_app.app(sc, recv, send)
                    return st, hd, b"".join(body_chunks)

                async def run_both():
                    nonlocal res_status, res_headers, chunks
                    res_status, res_headers, full_body = await run_asgi(scope)
                    self.assertEqual(res_status, 200)
                    self.assertEqual(res_headers.get("content-type"), "audio/mpeg")
                    self.assertEqual(res_headers.get("accept-ranges"), "bytes")
                    self.assertEqual(full_body, fake_mp3)

                    scope_range = {**scope, "headers": [(b"range", b"bytes=0-10")]}
                    res_status, res_headers, part_body = await run_asgi(scope_range)
                    self.assertEqual(res_status, 206)
                    self.assertEqual(part_body, fake_mp3[:11])

                asyncio.run(run_both())


if __name__ == "__main__":
    unittest.main()
