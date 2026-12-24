"""核心解析逻辑与数据底座产物回归测试。"""

from __future__ import annotations

import json
import sqlite3
import unittest

from arknights_db.parse.combat_mechanics import infer_combat_mechanics, load_combat_overrides
from arknights_db.parse.core import (
    compute_max_stats,
    format_rich_description,
    parse_modules,
    parse_rarity_num,
    parse_talents,
)
from arknights_db.parse.profile import (
    classify_arts_special_type,
    normalize_birthday,
    parse_exam_rating,
)
from arknights_db.parse.story import (
    StoryFocusTracker,
    direct_match_sprite,
    is_generic_speaker,
    normalize_sprite_base,
    parse_single_story_script,
)
from arknights_db.paths import DIST_DIR, VOICES_DIST_DIR


class TestUnitParsers(unittest.TestCase):
    def test_parse_rarity_num(self) -> None:
        self.assertEqual(parse_rarity_num("TIER_6"), 6)
        self.assertEqual(parse_rarity_num("TIER_1"), 1)
        self.assertEqual(parse_rarity_num(5), 6)

    def test_compute_max_stats_with_potential_and_favor(self) -> None:
        mock_raw = {
            "phases": [
                {
                    "attributesKeyFrames": [
                        {
                            "data": {
                                "maxHp": 2000,
                                "atk": 700,
                                "def": 300,
                                "magicResistance": 10,
                                "cost": 20,
                                "blockCnt": 2,
                                "baseAttackTime": 1.2,
                                "respawnTime": 70,
                            }
                        }
                    ]
                }
            ],
            "favorKeyFrames": [{"data": {"maxHp": 300, "atk": 90, "def": 0, "magicResistance": 5}}],
            "potentialRanks": [
                {"buff": {"attributes": {"attributeModifiers": [{"attributeType": "COST", "value": -1}]}}},
                {"buff": {"attributes": {"attributeModifiers": [{"attributeType": "COST", "value": -1}]}}},
                {"buff": {"attributes": {"attributeModifiers": [{"attributeType": "RESPAWN_TIME", "value": -4}]}}},
            ],
        }
        stats = compute_max_stats(mock_raw)
        self.assertEqual(stats["max_hp"], 2300)
        self.assertEqual(stats["max_atk"], 790)
        self.assertEqual(stats["max_pot_dp_cost"], 18)
        self.assertEqual(stats["max_pot_block"], 2)
        self.assertEqual(stats["respawn_time"], 66)

    def test_exam_rating_and_encrypted_arts_semantics(self) -> None:
        self.assertEqual(parse_exam_rating("卓越"), ("卓越", 5))
        self.assertEqual(parse_exam_rating("■■"), ("■■", None))
        self.assertEqual(normalize_birthday("12月23日"), "12-23")

        self.assertEqual(
            classify_arts_special_type("■■", "逻各斯", "感染者", False, set(), {"逻各斯"}),
            "加密_超常规/机密",
        )
        self.assertEqual(
            classify_arts_special_type("■■", "灰烬", "非感染者", True, {"灰烬"}, set()),
            "加密_无适配/异界联动",
        )

    def test_main_story_strict_rule(self) -> None:
        name_map = {"阿米娅": "char_002_amiya", "陈": "char_010_chen", "芬": "char_123_fang"}
        # 仅立绘无对话 -> 不算；仅对话无立绘 -> 不算；立绘+对话同脚本 -> 算
        script = """
        [Character(name="char_002_amiya_1#5")]
        [name="阿米娅"] 博士，准备好了吗？
        [charslot(slot="l", name="avg_010_chen_1#1$1")]
        [name="芬"] 报告！
        """
        hits = parse_single_story_script(script, name_map, {}, {})
        self.assertEqual(hits, {"char_002_amiya"})

    def test_focus_tracker_and_sprite_normalization(self) -> None:
        self.assertEqual(normalize_sprite_base("avg_1012_skadiSP_1#4$1"), "avg_1012_skadisp")
        self.assertEqual(normalize_sprite_base("avgnew_173_slchan_1#1$1"), "avgnew_173_slchan")
        self.assertEqual(normalize_sprite_base("char_empty"), "")

        c2p = {
            "char_003_kalts": "char_003_kalts",
            "char_4067_lolxh": "char_4067_lolxh",
            "char_458_rfrost": "char_458_rfrost",
        }
        n2p = {"003": "char_003_kalts", "4067": "char_4067_lolxh", "458": "char_458_rfrost"}
        self.assertEqual(direct_match_sprite("char_003_kaltsn07", c2p, {}, num_to_person=n2p), "char_003_kalts")
        self.assertEqual(direct_match_sprite("avg_lolxh_4067", c2p, {}, num_to_person=n2p), "char_4067_lolxh")
        # 绝不能把 avg_npc_458 误匹配为 458 号干员
        self.assertIsNone(direct_match_sprite("avg_npc_458", c2p, {}, num_to_person=n2p))

        tracker = StoryFocusTracker()
        tracker.feed_directive('[Character(name="avg_172_svrash_1", name2="avg_206_gnosis_1", focus=2)]')
        self.assertEqual(tracker.current_focus_sprite(), "avg_206_gnosis")
        tracker.feed_directive('[charslot(slot="l", name="avg_npc_001")]')
        tracker.feed_directive('[charslot(slot="r", name="avg_4065_judge_1", focus="r")]')
        self.assertEqual(tracker.current_focus_sprite(), "avg_4065_judge")
        tracker.feed_directive('[charslot(slot="r", focus="l,r")]')
        self.assertIsNone(tracker.current_focus_sprite())

        self.assertTrue(is_generic_speaker("年轻的贵族"))
        self.assertTrue(is_generic_speaker("居民A"))
        self.assertTrue(is_generic_speaker("父亲"))
        self.assertFalse(is_generic_speaker("恩希欧迪斯"))
        self.assertFalse(is_generic_speaker("拉维妮娅"))

    def test_combat_mechanics_inference_and_overrides(self) -> None:
        overrides = load_combat_overrides()
        # 1) 行医说“回复元素损伤”绝不能误判成输出元素损伤
        berry_core = {
            "char_id": "char_449_mulberry",
            "code_name": "桑葚",
            "profession": "医疗",
            "sub_profession": "行医",
            "position": "远程位",
            "trait_text": "恢复友方单位生命，并回复相当于攻击力50%的元素损伤",
            "talents": [],
            "skills": [{"description": "攻击范围内所有友方单位受到的元素损伤降低35%"}],
            "modules": [],
        }
        r1 = infer_combat_mechanics(berry_core, overrides)
        self.assertEqual(r1["damage_types"], ["无直接伤害(纯治疗/辅助)"])
        self.assertEqual(r1["anti_air_type"], "无法对空")

        # 2) 守望者说“飞行的友方单位”与执旗手“对空庇护”绝不能误判成对空
        flag_core = {
            "char_id": "char_flag_test",
            "code_name": "测试执旗手",
            "profession": "先锋",
            "sub_profession": "执旗手",
            "position": "近战位",
            "trait_text": "技能发动期间阻挡数变为0",
            "talents": [{"description": "周围八格的友方单位获得15%的对空庇护"}],
            "skills": [],
            "modules": [],
        }
        self.assertEqual(infer_combat_mechanics(flag_core, overrides)["anti_air_type"], "无法对空")

        # 3) 人工覆写生效（浊心斯卡蒂 / 陈）
        skalter_core = {
            "char_id": "char_1012_skadi2",
            "code_name": "浊心斯卡蒂",
            "profession": "辅助",
            "sub_profession": "吟游者",
            "position": "远程位",
            "trait_text": "不攻击，持续恢复范围内所有友军生命",
            "talents": [],
            "skills": [],
            "modules": [],
        }
        r2 = infer_combat_mechanics(skalter_core, overrides)
        self.assertEqual(r2["damage_types"], ["真实伤害"])
        self.assertEqual(r2["anti_air_type"], "仅对空造成伤害（非直接索敌）")

        chen_core = {
            "char_id": "char_010_chen",
            "code_name": "陈",
            "profession": "近卫",
            "sub_profession": "剑豪",
            "position": "近战位",
            "trait_text": "普通攻击连续造成两次伤害",
            "talents": [],
            "skills": [{"description": "对前方敌人造成物理伤害和法术伤害"}],
            "modules": [],
        }
        r3 = infer_combat_mechanics(chen_core, overrides)
        self.assertEqual(r3["damage_types"], ["物理伤害", "法术伤害"])
        self.assertEqual(r3["anti_air_type"], "条件对空索敌")

    def test_rich_description_and_hidden_talents_filtered(self) -> None:
        rich = format_rich_description(
            "技能造成<@ba.vup>{scale:0%}</>伤害并附带<$ba.stun>晕眩</>",
            [{"key": "scale", "value": 1.2}],
        )
        self.assertEqual(rich, "技能造成[[vup|120%]]伤害并附带[[kw|晕眩]]")

        mock_raw = {
            "talents": [
                {
                    "candidates": [
                        {
                            "name": "主天赋",
                            "description": "攻击+{atk:0%}",
                            "blackboard": [{"key": "atk", "value": 0.1}],
                            "unlockCondition": {"phase": "PHASE_1", "level": 1},
                            "requiredPotentialRank": 0,
                            "isHideTalent": False,
                        }
                    ]
                },
                {
                    "candidates": [
                        {
                            "name": None,
                            "description": None,
                            "unlockCondition": {"phase": "PHASE_0", "level": 1},
                            "requiredPotentialRank": 0,
                            "isHideTalent": True,
                        }
                    ]
                },
            ]
        }
        talents = parse_talents(mock_raw)
        self.assertEqual(len(talents), 1)
        self.assertEqual(talents[0]["slot"], 0)
        self.assertEqual(talents[0]["description"], "攻击+10%")

    def test_parse_modules_captures_range_and_filters_tokens(self) -> None:
        uniequip = {
            "charEquip": {"char_test": ["uniequip_001_test", "uniequip_002_test"]},
            "equipDict": {
                "uniequip_001_test": {"type": "INITIAL"},
                "uniequip_002_test": {
                    "type": "ADVANCED",
                    "uniEquipName": "测试模组",
                    "typeName1": "CHA",
                    "typeName2": "D",
                    "equipShiningColor": "red",
                    "isSpecialEquip": False,
                    "unlockEvolvePhase": "PHASE_2",
                    "unlockLevel": 60,
                    "missionList": ["m1"],
                    "uniEquipDesc": "测试故事背景",
                },
            },
            "missionList": {"m1": {"desc": "完成<@ba.kw>测试</>任务"}},
        }
        battle_eq = {
            "uniequip_002_test": {
                "phases": [
                    {
                        "equipLevel": 1,
                        "attributeBlackboard": [{"key": "atk", "value": 50.0}],
                        "parts": [
                            {
                                "isToken": False,
                                "overrideTraitDataBundle": {
                                    "candidates": [
                                        {
                                            "additionalDescription": "攻击范围扩大",
                                            "requiredPotentialRank": 0,
                                            "blackboard": [],
                                        }
                                    ]
                                },
                                "addOrOverrideTalentDataBundle": {
                                    "candidates": [
                                        {
                                            "displayRangeId": True,
                                            "rangeId": "y-3",
                                            "isHideTalent": True,
                                            "upgradeDescription": "",
                                        }
                                    ]
                                },
                            },
                            {
                                "isToken": True,
                                "overrideTraitDataBundle": {
                                    "candidates": [
                                        {
                                            "additionalDescription": "召唤物镜像重复",
                                            "requiredPotentialRank": 0,
                                            "blackboard": [],
                                        }
                                    ]
                                },
                            },
                        ],
                    }
                ]
            }
        }
        mods, used_ranges = parse_modules("char_test", uniequip, battle_eq)
        self.assertEqual(len(mods), 1)
        self.assertEqual(mods[0]["type_name"], "CHA-Δ")
        self.assertEqual(mods[0]["missions"], ["完成测试任务"])
        self.assertEqual(mods[0]["stages"][0]["attributes"], {"atk": 50})
        self.assertEqual(mods[0]["stages"][0]["range_override_id"], "y-3")
        self.assertEqual(len(mods[0]["stages"][0]["trait_effects"]), 1)
        self.assertIn("y-3", used_ranges)


class TestBuiltArtifacts(unittest.TestCase):
    def test_sqlite_and_json_consistency(self) -> None:
        db_path = DIST_DIR / "arknights.sqlite"
        core_path = DIST_DIR / "operators.core.json"
        self.assertTrue(db_path.exists(), "dist/arknights.sqlite 不存在")
        self.assertTrue(core_path.exists(), "dist/operators.core.json 不存在")

        core_data = json.loads(core_path.read_text(encoding="utf-8"))
        self.assertGreaterEqual(core_data["meta"]["unique_operators"], 440)
        self.assertEqual(core_data["meta"]["total_records"], len(core_data["operators"]))

        conn = sqlite3.connect(str(db_path))
        try:
            row_cnt = conn.execute("SELECT COUNT(*) FROM operators").fetchone()[0]
            uniq_cnt = conn.execute("SELECT COUNT(DISTINCT canonical_operator_id) FROM operators").fetchone()[0]
            self.assertEqual(row_cnt, core_data["meta"]["total_records"])
            self.assertEqual(uniq_cnt, core_data["meta"]["unique_operators"])

            # 阿米娅 3 形态去重验证
            amiya_forms = conn.execute(
                "SELECT char_id, profession FROM operators WHERE canonical_operator_id = 'char_002_amiya'"
            ).fetchall()
            self.assertEqual(len(amiya_forms), 3)

            # FTS5 中文台词全文检索验证
            fts_hits = conn.execute(
                "SELECT DISTINCT code_name FROM operator_voices_fts WHERE operator_voices_fts MATCH '罗德岛'"
            ).fetchall()
            self.assertGreater(len(fts_hits), 20)

            # 抽检报告中的关键干员：逻各斯、灰烬、CONFESS-47、莫菲丝
            for name in ("逻各斯", "灰烬", "CONFESS-47", "莫菲丝", "初旬"):
                r = conn.execute(
                    "SELECT code_name, cn_release_date FROM operators WHERE code_name = ?", (name,)
                ).fetchone()
                self.assertIsNotNone(r, f"缺少干员: {name}")
                self.assertIsNotNone(r[1], f"干员缺少实装日期: {name}")
        finally:
            conn.close()

        # 抽检 voices 分片文件
        self.assertTrue((VOICES_DIST_DIR / "char_002_amiya.json").exists())


if __name__ == "__main__":
    unittest.main()
