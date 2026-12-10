"""全剧情库检索、上下文字段、条状阅读器与角色同人聚合测试。"""

from __future__ import annotations

import unittest

from arknights_web import story_queries
from arknights_web.db import connect, connect_stories


class TestStoryQueries(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.op_conn = connect()
        cls.story_conn = connect_stories()
        if cls.story_conn is None:
            raise RuntimeError("dist/arknights_stories.sqlite 尚未生成")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.op_conn.close()
        if cls.story_conn:
            cls.story_conn.close()

    def test_stories_meta_full_coverage(self) -> None:
        meta = story_queries.get_stories_meta(self.story_conn)
        self.assertGreaterEqual(meta["total_stories"], 2000)
        self.assertGreater(meta["total_lines"], 200000)
        for t in ("main", "ss", "mini", "memory"):
            self.assertGreater(meta["by_type"].get(t, 0), 100)

    def test_search_stories_with_context_and_reader(self) -> None:
        res = story_queries.search_stories(self.story_conn, self.op_conn, "源石技艺")
        self.assertGreater(res["total"], 50)
        first = res["items"][0]
        self.assertTrue(first["context"])
        self.assertTrue(any(c["is_hit"] and "\u0001源石技艺\u0002" in c["text"] for c in first["context"]))

        reader = story_queries.get_story_reader(self.story_conn, self.op_conn, first["story_id"])
        self.assertIsNotNone(reader)
        self.assertGreater(len(reader["lines"]), 5)

    def test_operator_person_identity_across_alters(self) -> None:
        # 缄默德克萨斯与德克萨斯应共享完全一致的全剧情登场记录
        tx1 = story_queries.get_operator_all_stories(self.story_conn, self.op_conn, "char_102_texas")
        tx2 = story_queries.get_operator_all_stories(self.story_conn, self.op_conn, "char_1028_texas2")
        self.assertEqual([g["group_id"] for g in tx1], [g["group_id"] for g in tx2])
        self.assertTrue(any("叙拉古人" in g["group_name"] for g in tx1))

        # 浊心斯卡蒂与斯卡蒂共享全剧情登场记录
        sk1 = story_queries.get_operator_all_stories(self.story_conn, self.op_conn, "char_263_skadi")
        sk2 = story_queries.get_operator_all_stories(self.story_conn, self.op_conn, "char_1012_skadi2")
        self.assertEqual([g["group_id"] for g in sk1], [g["group_id"] for g in sk2])
        self.assertGreater(len(sk1), 2)

    def test_aliases_and_npc_sprites_resolved_stories(self) -> None:
        # 之前因真名或非标立绘挂零的干员均已找回个人密录与活动/主线剧情
        for cid in ("char_4065_judge", "char_4042_lumen", "char_4072_ironmn", "char_496_wildmn", "char_4037_demetr"):
            stories = story_queries.get_operator_all_stories(self.story_conn, self.op_conn, cid)
            self.assertGreater(len(stories), 0, f"{cid} 应存在剧情登场记录")

        # 绝不误把活水乐队 NPC Frost 或愚人号海怪归入 R6 联动霜华
        rfrost_stories = story_queries.get_operator_all_stories(self.story_conn, self.op_conn, "char_458_rfrost")
        self.assertFalse(any("愚人号" in g["group_name"] for g in rfrost_stories))


if __name__ == "__main__":
    unittest.main()
