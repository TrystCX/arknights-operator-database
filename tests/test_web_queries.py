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


if __name__ == "__main__":
    unittest.main()
