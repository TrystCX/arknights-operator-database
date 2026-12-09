"""数据质量检查与 Deep Search 报告基准对账。"""

from __future__ import annotations

import json
from pathlib import Path

from arknights_db.paths import DIST_DIR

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
