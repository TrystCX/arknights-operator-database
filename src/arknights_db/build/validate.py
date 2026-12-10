"""数据质量检查与 Deep Search 报告基准对账。"""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path

from arknights_db.paths import DIST_DIR, STORIES_DB_PATH

REPORT_EXAM_BENCHMARK = {
    "逻各斯": ("标准", "卓越", "标准", "优良", "卓越", "encrypted", "加密_超常规/机密"),
    "电弧": ("普通", "标准", "标准", "优良", "优良", "优良", "常规评级"),
    "阿兰娜": ("标准", "普通", "标准", "普通", "标准", "普通", "常规评级"),
    "灰烬": ("普通", "标准", "普通", "优良", "优良", "encrypted", "加密_无适配/异界联动"),
    "双月": ("普通", "优良", "普通", "优良", "优良", "encrypted", "加密_无适配/异界联动"),
    "齐尔查克": ("缺陷", "标准", "普通", "标准", "缺陷", "encrypted", "加密_无适配/异界联动"),
}


def generate_quality_report(dataset: dict | None = None) -> tuple[Path, bool]:
    """生成 dist/quality_report.md 并返回 (报告路径, 基准校验是否全部通过)。"""
    if dataset is None:
        core_path = DIST_DIR / "operators.core.json"
        data = json.loads(core_path.read_text(encoding="utf-8"))
        operators = data["operators"]
    else:
        operators = dataset["operators"]

    total_records = len(operators)
    unique_count = len({op["canonical_operator_id"] for op in operators})
    alters = [op for op in operators if op["is_alter"]]
    collabs = [op for op in operators if op["is_collab"]]
    class_changes = [op for op in operators if op["is_class_change"]]
    main_story_ops = [op for op in operators if op["main_story_appeared"]]

    check_fields = [
        "cn_release_date",
        "acq_tier1",
        "sub_profession",
        "faction",
        "gender",
        "race",
        "birthplace",
        "illustrator",
        "exam_originium_arts_assimilation",
    ]
    coverage_lines = []
    for field in check_fields:
        valid = sum(
            1
            for op in operators
            if op.get(field) not in (None, "", "未知", "未检测", [])
        )
        pct = valid * 100.0 / total_records if total_records else 0.0
        coverage_lines.append(f"| `{field}` | {valid}/{total_records} | {pct:.1f}% |")

    by_name = {op["code_name"]: op for op in operators}
    benchmark_lines = []
    all_ok = True
    for name, expected in REPORT_EXAM_BENCHMARK.items():
        op = by_name.get(name)
        if not op:
            benchmark_lines.append(f"| {name} | 缺失 | ❌ |")
            all_ok = False
            continue
        actual_arts = op["exam_originium_arts_assimilation"]
        norm_arts = "encrypted" if ("□" in actual_arts or "■" in actual_arts) else actual_arts
        actual = (
            op["exam_physical_strength"],
            op["exam_mobility"],
            op["exam_physical_resilience"],
            op["exam_tactical_acumen"],
            op["exam_combat_skill"],
            norm_arts,
            op["arts_special_type"],
        )
        ok = actual == expected
        if not ok:
            all_ok = False
        benchmark_lines.append(
            f"| {name} | {actual[0]}/{actual[1]}/{actual[2]}/{actual[3]}/{actual[4]}/{actual_arts} ({actual[6]}) | {'✅' if ok else '❌ 期望 ' + str(expected)} |"
        )

    encrypted_ops = [
        op
        for op in operators
        if "□" in (op.get("exam_originium_arts_assimilation") or "")
        or "■" in (op.get("exam_originium_arts_assimilation") or "")
    ]

    with_avatar = [op for op in operators if op.get("avatar_path")]
    missing_avatar = [op["code_name"] for op in operators if not op.get("avatar_path")]
    avatar_bytes = sum(op.get("avatar_bytes", 0) for op in with_avatar)
    avg_kb = avatar_bytes / len(with_avatar) / 1024 if with_avatar else 0.0

    report = [
        "# 《明日方舟》全量干员数据底座质检报告",
        "",
        "## 1. 规模与实体口径总览",
        f"- 平铺记录总数（含升变形态）：**{total_records}**",
        f"- 去重独立干员数（`canonical_operator_id`）：**{unique_count}**",
        f"- 升变形态记录数：{len(class_changes)}（阿米娅 术师/近卫/医疗）",
        f"- 异格干员数：{len(alters)}",
        f"- 联动干员数：{len(collabs)}",
        f"- 主线剧情正式登场干员数（严格口径）：**{len(main_story_ops)}**",
        "",
        "## 2. 核心字段非空覆盖率",
        "| 字段 | 有效填充 | 覆盖率 |",
        "| :--- | :--- | :--- |",
        *coverage_lines,
        "",
        "## 3. 报告基准样例自动对账（六维体检 + 加密语义）",
        "| 干员 | 实测解析结果 | 校验 |",
        "| :--- | :--- | :--- |",
        *benchmark_lines,
        "",
        "## 4. AVIF 头像",
        f"- 覆盖率：**{len(with_avatar)}/{total_records}**",
        f"- 总体积：{avatar_bytes / 1024 / 1024:.2f} MB，平均每张 {avg_kb:.1f} KB",
        f"- 缺失：{', '.join(missing_avatar) if missing_avatar else '无'}",
        "",
        f"## 5. 六维体检含加密符号干员清单（共 {len(encrypted_ops)} 条）",
        "| 代号 | 源石技艺适应性 | 感染状态 | 联动 | 语义分类 |",
        "| :--- | :--- | :--- | :--- | :--- |",
    ]
    for op in encrypted_ops:
        report.append(
            f"| {op['code_name']} | {op['exam_originium_arts_assimilation']} | {op['is_infected']} | {op['is_collab']} | {op['arts_special_type']} |"
        )

    DIST_DIR.mkdir(parents=True, exist_ok=True)
    report_path = DIST_DIR / "quality_report.md"
    report_path.write_text("\n".join(report) + "\n", encoding="utf-8")
    return report_path, all_ok


def generate_alias_audit_report(dataset: dict | None = None, stories_db_path: Path | None = None) -> Path | None:
    """生成 dist/alias_audit_report.md，供人工审阅自动识别的干员真名别称、历史立绘与零剧情清单。"""
    resolution = (dataset or {}).get("story_resolution")
    if resolution is None:
        return None

    sdb = stories_db_path or STORIES_DB_PATH
    op_stories: dict[str, int] = {}
    dialogue_total = 0
    dialogue_matched = 0
    if sdb.exists():
        conn = sqlite3.connect(str(sdb))
        try:
            dialogue_total = conn.execute("SELECT COUNT(*) FROM story_lines WHERE line_type='dialogue'").fetchone()[0]
            dialogue_matched = conn.execute(
                "SELECT COUNT(*) FROM story_lines WHERE line_type='dialogue' AND person_id IS NOT NULL"
            ).fetchone()[0]
            for pid, cnt in conn.execute(
                "SELECT person_id, COUNT(*) FROM story_character_appearances GROUP BY person_id"
            ):
                op_stories[pid] = cnt
        finally:
            conn.close()

    all_aliases: list[tuple[str, str, str, int]] = []
    for pid, items in resolution.person_aliases.items():
        cname = resolution.person_to_code_name.get(pid, pid)
        for it in items:
            all_aliases.append((cname, it["name"], it["source"], it["hits"]))
    all_aliases.sort(key=lambda x: (-x[3], x[0], x[1]))

    all_sprites: list[tuple[str, str, str, int]] = []
    for pid, items in resolution.person_sprites.items():
        cname = resolution.person_to_code_name.get(pid, pid)
        for it in items:
            all_sprites.append((cname, it["sprite"], it["source"], it["hits"]))
    all_sprites.sort(key=lambda x: (-x[3], x[0], x[1]))

    zero_ops = sorted(
        (cname, pid)
        for pid, cname in resolution.person_to_code_name.items()
        if op_stories.get(pid, 0) == 0
    )

    lines = [
        "# 《明日方舟》干员剧情别称与立绘关联审计报告",
        "",
        "## 1. 总体覆盖概况",
        f"- 拥有剧情登场记录的独立干员：**{len(op_stories)} / {len(resolution.person_to_code_name)}**",
        (
            f"- 全剧情对话台词归属率：**{dialogue_matched} / {dialogue_total} ({dialogue_matched * 100.0 / dialogue_total:.1f}%)**"
            if dialogue_total
            else "- 全剧情对话统计：未检测到剧情库"
        ),
        f"- 有效说话人名称映射总条数：{resolution.stats.get('total_speaker_mappings', 0)}（其中非官方代号真名/别称 {len(all_aliases)} 条）",
        f"- 有效立绘映射总条数：{resolution.stats.get('total_sprite_mappings', 0)}（其中非直连/NPC/特殊立绘 {len(all_sprites)} 条）",
        "",
        "> 若发现个别错配或遗漏，请直接修改 `overrides/story_aliases.json`（支持 `speaker_aliases` / `sprite_prefix_aliases` / `blocked_speakers` / `blocked_sprites` / `blocked_pairs`），然后运行 `更新数据库.bat` 或 `python -m arknights_db build` 即可保留人工修正无损重建。",
        "",
        f"## 2. 已识别的干员真名 / 剧情别称明细（共 {len(all_aliases)} 条，按出现句数倒序）",
        "| 干员代号 | 剧情用名 / 真名 / 外文名 | 发现来源 | 剧情出现句数 |",
        "| :--- | :--- | :--- | :--- |",
    ]
    for cname, alias, src, hits in all_aliases:
        lines.append(f"| {cname} | {alias} | `{src}` | {hits} |")

    lines.extend(
        [
            "",
            f"## 3. 已绑定的历史立绘 / NPC 立绘 / 特殊前缀明细（共 {len(all_sprites)} 条）",
            "| 干员代号 | 立绘基名 | 发现来源 | 焦点出现句数 |",
            "| :--- | :--- | :--- | :--- |",
        ]
    )
    for cname, sp, src, hits in all_sprites:
        lines.append(f"| {cname} | `{sp}` | `{src}` | {hits} |")

    lines.extend(
        [
            "",
            f"## 4. 尚未检索到剧情登场的干员（共 {len(zero_ops)} 名）",
            "| 干员代号 | 内部 ID |",
            "| :--- | :--- |",
        ]
    )
    for cname, pid in zero_ops:
        lines.append(f"| {cname} | `{pid}` |")

    out_path = DIST_DIR / "alias_audit_report.md"
    out_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return out_path
