"""统一命令行入口：fetch / build / validate / all / query。"""

from __future__ import annotations

import argparse
import io
import sqlite3
import sys

from arknights_db.build.export_avatars import export_avatars
from arknights_db.build.export_json import export_json_bundle
from arknights_db.build.export_sqlite import export_sqlite
from arknights_db.build.illust_focus import (
    collect_portrait_ids,
    compute_focus_map,
    fetch_portraits,
    fetch_raw_illusts,
    render_focus_samples,
)
from arknights_db.build.merge import build_unified_dataset
from arknights_db.build.stories import build_stories_database
from arknights_db.build.timeline import build_timeline_events
from arknights_db.build.upgrade_raw_prts import upgrade_raw_from_prts
from arknights_db.build.validate import generate_alias_audit_report, generate_quality_report
from arknights_db.fetch.avatars import fetch_avatars
from arknights_db.fetch.gamedata import fetch_gamedata
from arknights_db.fetch.prts import fetch_prts_all
from arknights_db.parse.filters import collect_regular_characters, load_excel_json
from arknights_db.paths import DIST_DIR


def _ensure_utf8_stdout() -> None:
    if hasattr(sys.stdout, "buffer"):
        sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")


def cmd_fetch(force_prts: bool = False) -> None:
    fetch_gamedata(force_update=True)
    fetch_prts_all(force=force_prts)
    chars = collect_regular_characters(
        load_excel_json("character_table.json"),
        load_excel_json("char_patch_table.json"),
        load_excel_json("char_meta_table.json"),
    )
    ids = sorted({c.char_id for c in chars} | {c.canonical_operator_id for c in chars})
    fetch_avatars(ids)


def cmd_build() -> dict:
    print("[build] 正在合并双源数据并应用解析规则...")
    dataset = build_unified_dataset()
    avatars = export_avatars(dataset["operators"])
    for op in dataset["operators"]:
        info = avatars.get(op["char_id"])
        op["avatar_path"] = info["avatar"] if info else None
        op["avatar_bytes"] = info["bytes"] if info else 0
    dataset["timeline_events"] = build_timeline_events(
        dataset["operators"],
        dataset.get("story_review_table", {}),
    )
    print(f"[build] AVIF 头像: {len(avatars)}/{len(dataset['operators'])}, 编年史节点: {len(dataset['timeline_events'])}")
    story_stats = build_stories_database(resolution=dataset.get("story_resolution"))
    app_by_person = story_stats.get("appearances_by_person", {})
    for op in dataset["operators"]:
        person_id = op.get("alter_base_char_id") or op["canonical_operator_id"]
        app_info = app_by_person.get(person_id, {})
        st_types = list(app_info.get("story_types") or [])
        if op.get("main_story_appeared") and "主线剧情" not in st_types:
            st_types.insert(0, "主线剧情")
        st_groups = list(app_info.get("story_groups") or [])
        for chap in op.get("main_story_chapters") or []:
            if chap not in st_groups:
                st_groups.append(chap)
        op["story_types"] = st_types
        op["story_groups"] = st_groups
    sqlite_path = export_sqlite(dataset)
    core_path, voices_dir = export_json_bundle(dataset)
    print(f"[build] SQLite 已输出: {sqlite_path}")
    print(f"[build] JSON 已输出: {core_path} & {voices_dir}")
    audit_path = generate_alias_audit_report(dataset)
    if audit_path:
        print(f"[build] 别称与立绘审计报告已输出: {audit_path}")
    return dataset


def cmd_validate(dataset: dict | None = None) -> None:
    report_path, ok = generate_quality_report(dataset)
    print(f"[validate] 质检报告已生成: {report_path} (基准样例校验={'通过' if ok else '存在差异'})")


def cmd_upgrade_raw(workers: int = 6, dry_run: bool = False) -> None:
    report = upgrade_raw_from_prts(workers=workers, dry_run=dry_run)
    if dry_run:
        print(f"[prts-upgrade] Dry-Run 统计：待升级 {report['candidates']} 张，净增约 {report['estimated_delta_mb']} MB")
        for row in report["sample"][:10]:
            print(f"  - {row['code_name']} ({row['label']}): {row['local']} -> {row['prts']} [{row['prts_file']}]")


def cmd_query(sql: str) -> None:
    db_path = DIST_DIR / "arknights.sqlite"
    conn = sqlite3.connect(str(db_path))
    try:
        cur = conn.execute(sql)
        cols = [d[0] for d in cur.description] if cur.description else []
        if cols:
            print(" | ".join(cols))
        for row in cur.fetchall():
            print(" | ".join(str(x) for x in row))
    finally:
        conn.close()


def cmd_focus(
    with_raw: bool = False,
    force: bool = False,
    retry_low: bool = False,
    sample_image: str | None = None,
    workers: int = 8,
) -> None:
    from pathlib import Path

    pids = collect_portrait_ids()
    print(f"[focus] 从数据库收集到 {len(pids)} 个唯一 portrait_id")
    fetch_portraits(pids, force=force, workers=workers)
    if with_raw:
        fetch_raw_illusts(pids, force=force, workers=workers)
    compute_focus_map(pids, force=force, retry_low=retry_low, workers=max(1, min(workers, 6)))
    if sample_image:
        render_focus_samples(Path(sample_image))


def main(argv: list[str] | None = None) -> int:
    _ensure_utf8_stdout()
    parser = argparse.ArgumentParser(prog="arknights-db", description="明日方舟全干员数据底座 CLI")
    sub = parser.add_subparsers(dest="command", required=True)

    p_fetch = sub.add_parser("fetch", help="拉取/更新 ArknightsGameData 与 PRTS Wiki")
    p_fetch.add_argument("--force-prts", action="store_true", help="强制刷新 PRTS 缓存")

    sub.add_parser("build", help="构建 SQLite 与 JSON 数据底座")
    sub.add_parser("validate", help="生成质检报告并做基准校验")

    p_all = sub.add_parser("all", help="依次执行 fetch -> build -> validate")
    p_all.add_argument("--force-prts", action="store_true", help="强制刷新 PRTS 缓存")

    p_focus = sub.add_parser("focus", help="拉取官方 portrait/原图 并预计算立绘半身锚点")
    p_focus.add_argument("--with-raw", action="store_true", help="同步全量拉取官方原图 PNG 到 data/cache/illusts_raw/")
    p_focus.add_argument("--force", action="store_true", help="强制重新拉取与重算全部锚点")
    p_focus.add_argument("--retry-low", action="store_true", help="仅重算低于阈值或缺失的立绘锚点")
    p_focus.add_argument("--sample-image", default=None, help="输出抽样校验拼图路径")
    p_focus.add_argument("--workers", type=int, default=8, help="下载并发数（默认 8）")

    p_upgrade = sub.add_parser("upgrade-raw", help="从 PRTS Wiki 无损升级本地低分辨率立绘原图")
    p_upgrade.add_argument("--workers", type=int, default=6, help="PRTS 下载并发数（默认 6）")
    p_upgrade.add_argument("--dry-run", action="store_true", help="仅统计待升级清单与体积，不下载")

    p_query = sub.add_parser("query", help="对 dist/arknights.sqlite 执行 SQL 查询")
    p_query.add_argument("sql", help="SQL 查询语句")

    args = parser.parse_args(argv)
    if args.command == "fetch":
        cmd_fetch(force_prts=args.force_prts)
    elif args.command == "build":
        cmd_build()
    elif args.command == "validate":
        cmd_validate()
    elif args.command == "all":
        cmd_fetch(force_prts=args.force_prts)
        ds = cmd_build()
        cmd_validate(ds)
    elif args.command == "focus":
        cmd_focus(
            with_raw=args.with_raw,
            force=args.force,
            retry_low=args.retry_low,
            sample_image=args.sample_image,
            workers=args.workers,
        )
    elif args.command == "upgrade-raw":
        cmd_upgrade_raw(workers=args.workers, dry_run=args.dry_run)
    elif args.command == "query":
        cmd_query(args.sql)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
