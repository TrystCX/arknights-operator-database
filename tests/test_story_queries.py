"""全剧情库检索、上下文字段、条状阅读器与角色同人聚合测试。"""

from __future__ import annotations

import unittest

from arknights_db.paths import AVATARS_DIST_DIR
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

    def test_new_aliases_and_doctor_avatar(self) -> None:
        # 补齐后的干员真名/外号应能准确归属到对应干员
        expected_speakers = {
            "玛莉娅": "char_423_blemsh",
            "索娜": "char_420_flamtl",
            "格蕾纳蒂": "char_431_ashlok",
            "萌萌香": "char_4202_haruka",
            "卢西恩": "char_250_phatom",
            "艾利奥特": "char_472_pasngr",
            "“沙卒”": "char_472_pasngr",
            "烛骑士": "char_4098_vvana",
            "薇薇安": "char_4098_vvana",
            "梅里塔": "char_4170_hdbell",
        }
        for spk, pid in expected_speakers.items():
            row = self.story_conn.execute(
                "SELECT COUNT(*), COUNT(DISTINCT person_id), MAX(person_id) "
                "FROM story_lines WHERE line_type='dialogue' AND speaker=?",
                (spk,),
            ).fetchone()
            self.assertGreater(row[0], 0, f"{spk} 应存在剧情台词")
            self.assertEqual(row[1], 1)
            self.assertEqual(row[2], pid)

        # 确认焰尾密录与行铃剧情已找回出场记录
        self.assertTrue(
            any(g["entry_type"] == "memory" for g in story_queries.get_operator_all_stories(self.story_conn, self.op_conn, "char_420_flamtl"))
        )
        self.assertGreater(
            len(story_queries.get_operator_all_stories(self.story_conn, self.op_conn, "char_4170_hdbell")),
            0,
        )

        # 非干员/不确定角色不得被误关联到干员
        for unmapped in ("古斯塔夫", "解真"):
            row = self.story_conn.execute(
                "SELECT COUNT(*) FROM story_lines WHERE speaker=? AND person_id IS NOT NULL",
                (unmapped,),
            ).fetchone()
            self.assertEqual(row[0], 0)

        # 博士固定兜帽头像资源存在，且阅读器/检索接口对博士选项与博士发言正确注入头像路径
        doc_avif = AVATARS_DIST_DIR / "doctor.avif"
        self.assertTrue(doc_avif.is_file() and doc_avif.stat().st_size > 1000)

        reader = story_queries.get_story_reader(self.story_conn, self.op_conn, "obt/main/level_main_01-03_beg")
        self.assertIsNotNone(reader)
        decisions = [ln for ln in reader["lines"] if ln["line_type"] == "decision"]
        self.assertTrue(decisions)
        self.assertEqual(decisions[0]["avatar_path"], "avatars/doctor.avif")
        self.assertIsNone(decisions[0]["person_id"])
        self.assertIsNone(decisions[0]["char_id"])

        doc_line = self.story_conn.execute(
            "SELECT story_id, line_no, text FROM story_lines WHERE line_type='dialogue' AND speaker='博士' LIMIT 1"
        ).fetchone()
        self.assertIsNotNone(doc_line)
        doc_reader = story_queries.get_story_reader(self.story_conn, self.op_conn, doc_line["story_id"])
        matched_doc = [ln for ln in doc_reader["lines"] if ln["line_no"] == doc_line["line_no"]]
        self.assertEqual(matched_doc[0]["avatar_path"], "avatars/doctor.avif")
        self.assertIsNone(matched_doc[0]["person_id"])

        search_res = story_queries.search_stories(self.story_conn, self.op_conn, "正面碾压过去就好")
        self.assertGreater(search_res["total"], 0)
        hit_ctx = [c for c in search_res["items"][0]["context"] if c["is_hit"]]
        self.assertEqual(hit_ctx[0]["line_type"], "decision")
        self.assertEqual(hit_ctx[0]["avatar_path"], "avatars/doctor.avif")

    def test_search_stories_groups_stages_and_aliases(self) -> None:
        # 关卡编号直达检索
        cw10 = story_queries.search_stories(self.story_conn, self.op_conn, "CW-10")
        self.assertTrue(cw10["matched_stories"])
        self.assertEqual(cw10["matched_stories"][0]["story_code"], "CW-10")
        self.assertEqual(cw10["matched_stories"][0]["group_name"], "孤星")

        # 活动标题与社区别名检索
        lonestar = story_queries.search_stories(self.story_conn, self.op_conn, "孤星")
        self.assertTrue(any(g["group_name"] == "孤星" for g in lonestar["matched_groups"]))

        rhine = story_queries.search_stories(self.story_conn, self.op_conn, "莱茵活动")
        self.assertTrue(any(g["group_name"] == "孤星" for g in rhine["matched_groups"]))

        ch8 = story_queries.search_stories(self.story_conn, self.op_conn, "第八章")
        self.assertTrue(any(g["group_id"] == "main_8" for g in ch8["matched_groups"]))

        # 目录筛选支持别名
        r6_groups = story_queries.list_story_groups(self.story_conn, q="彩六")
        self.assertGreaterEqual(len(r6_groups), 1)
        ch8_groups = story_queries.list_story_groups(self.story_conn, q="第8章")
        self.assertTrue(any(g["group_id"] == "main_8" for g in ch8_groups))


if __name__ == "__main__":
    unittest.main()
