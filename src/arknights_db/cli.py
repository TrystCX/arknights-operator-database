"""统一命令行入口：fetch / build / validate / all / query。"""

from __future__ import annotations

import argparse
import io
import sqlite3
import sys

from arknights_db.build.export_avatars import export_avatars
from arknights_db.build.export_json import export_json_bundle
from arknights_db.build.export_sqlite import export_sqlite
from arknights_db.build.merge import build_unified_dataset
from arknights_db.build.stories import build_stories_database
from arknights_db.build.timeline import build_timeline_events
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
    elif args.command == "query":
        cmd_query(args.sql)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
