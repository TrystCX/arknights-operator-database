"""Web 查询层单元测试（直接调用 queries，基于已构建的 dist/arknights.sqlite）。"""

from __future__ import annotations

import unittest

from arknights_web import queries
from arknights_web.db import connect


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
        res = queries.search_voices(self.conn, "罗德岛")
        self.assertGreater(res["total"], 20)
        self.assertIn("\u0001罗德岛\u0002", res["items"][0]["text"])
        short = queries.search_voices(self.conn, "博士")
        self.assertGreater(short["total"], 100)
        self.assertIn("\u0001博士\u0002", short["items"][0]["text"])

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

        # tags 不含空字符串
        for op in queries.list_operators_lite(self.conn):
            self.assertNotIn("", op["tags"])


if __name__ == "__main__":
    unittest.main()
