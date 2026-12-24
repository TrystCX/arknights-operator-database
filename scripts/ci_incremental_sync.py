"""GitHub Actions 增量数据同步辅助脚本。

子命令：
  check                     比对上游 ArknightsGameData commit 与远端状态，快速判定是否需要重建。
  build-and-validate        拉取最新数据、构建双 SQLite/头像、执行强质检门禁并刷回 WAL。
  fetch-incremental-illusts 仅针对远端缺失的新增/待补立绘抓取原图/预览并更新半身锚点。
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
import sqlite3
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]
SRC_DIR = ROOT_DIR / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))


def _ensure_utf8_stdout() -> None:
    if hasattr(sys.stdout, "buffer") and (sys.stdout.encoding or "").lower() != "utf-8":
        sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")


def _write_github_output(values: dict[str, str], output_path: Path | None = None) -> None:
    target = output_path
    if target is None:
        env_path = os.environ.get("GITHUB_OUTPUT", "").strip()
        if not env_path:
            return
        target = Path(env_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    with target.open("a", encoding="utf-8") as f:
        for k, v in values.items():
            f.write(f"{k}={v}\n")


def _load_json_dict(path: Path | None) -> dict:
    if not path or not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8-sig"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _load_name_list(path: Path | None) -> set[str]:
    if not path or not path.exists():
        return set()
    names: set[str] = set()
    for line in path.read_text(encoding="utf-8-sig", errors="replace").splitlines():
        name = line.strip()
        if name:
            names.add(name)
    return names


def _sha256_file(path: Path) -> str | None:
    if not path.exists():
        return None
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def decide_should_run(
    *,
    upstream_commit: str,
    remote_state: dict,
    force: bool = False,
) -> tuple[bool, str]:
    """根据上游 commit、远端上次状态与 force 开关判定是否执行全量构建。"""
    if force:
        return True, "manual_force"
    last_commit = str(remote_state.get("gamedata_commit") or "").strip()
    if not upstream_commit:
        return True, "missing_upstream_commit"
    if upstream_commit != last_commit:
        return True, "gamedata_updated"
    pending = remote_state.get("pending_pids") or []
    if isinstance(pending, list) and len(pending) > 0:
        return True, "retry_pending_illusts"
    return False, "up_to_date"


def select_incremental_targets(
    *,
    all_pids: list[str],
    remote_raws: set[str],
    existing_focus: dict,
    prev_pending: list[str] | set[str],
    safe_name_fn,
    include_missing_raw: bool = False,
) -> list[str]:
    """保序筛选需要本次抓取的新增/待补 portrait_id。

    默认仅针对 overrides/illust_focus.json 中缺失锚点或处于 pending_pids 的条目抓取，
    避免因远端历史原图未全量预传而误触发数 GB 全量补下。
    """
    pending_set = {str(p).strip() for p in prev_pending if str(p).strip()}
    targets: list[str] = []
    for pid in all_pids:
        sname = safe_name_fn(pid)
        need_focus = pid not in existing_focus
        need_pending = pid in pending_set
        need_raw = include_missing_raw and (f"{sname}.png" not in remote_raws)
        if need_raw or need_focus or need_pending:
            targets.append(pid)
    return targets


def _checkpoint_sqlite(db_path: Path) -> None:
    conn = sqlite3.connect(str(db_path), timeout=10.0)
    try:
        conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    finally:
        conn.close()


def _is_nonempty_file(path: Path) -> bool:
    try:
        return path.is_file() and path.stat().st_size >= 16
    except OSError:
        return False


def cmd_check(args: argparse.Namespace) -> int:
    remote_state = _load_json_dict(Path(args.remote_state) if args.remote_state else None)
    upstream_commit = (args.upstream_commit or "").strip()
    should_run, reason = decide_should_run(
        upstream_commit=upstream_commit,
        remote_state=remote_state,
        force=bool(args.force),
    )
    summary = {
        "should_run": should_run,
        "reason": reason,
        "upstream_commit": upstream_commit,
        "last_gamedata_commit": str(remote_state.get("gamedata_commit") or ""),
        "pending_count": len(remote_state.get("pending_pids") or []),
    }
    print(json.dumps(summary, ensure_ascii=False))
    _write_github_output(
        {
            "should_run": "true" if should_run else "false",
            "reason": reason,
            "upstream_commit": upstream_commit,
        },
        Path(args.github_output) if args.github_output else None,
    )
    return 0


def cmd_build_and_validate(args: argparse.Namespace) -> int:
    from arknights_db.build.validate import generate_quality_report
    from arknights_db.cli import cmd_build, cmd_fetch
    from arknights_db.paths import DIST_DIR, STORIES_DB_PATH

    if not args.skip_fetch:
        cmd_fetch(force_prts=True)

    dataset = cmd_build()
    report_path, ok = generate_quality_report(dataset)
    print(f"[ci-validate] 质检报告: {report_path} (benchmark_ok={ok})")

    op_count = len(dataset.get("operators") or [])
    main_db = DIST_DIR / "arknights.sqlite"
    errors: list[str] = []
    if not ok:
        errors.append("基准样例校验未通过")
    if op_count < 400:
        errors.append(f"干员记录数异常偏低: {op_count} < 400")
    if not _is_nonempty_file(main_db):
        errors.append(f"主数据库缺失或为空: {main_db}")
    if not _is_nonempty_file(STORIES_DB_PATH):
        errors.append(f"剧情数据库缺失或为空: {STORIES_DB_PATH}")

    if errors:
        print("[ci-validate] 门禁拦截，中止同步:", "; ".join(errors), file=sys.stderr)
        return 1

    _checkpoint_sqlite(main_db)
    _checkpoint_sqlite(STORIES_DB_PATH)
    print(f"[ci-validate] 门禁通过并完成 WAL checkpoint (operators={op_count})")
    return 0


def _read_db_counts(db_path: Path) -> tuple[int, int]:
    if not db_path.exists():
        return 0, 0
    conn = sqlite3.connect(str(db_path))
    try:
        ops = int(conn.execute("SELECT COUNT(*) FROM operators").fetchone()[0])
        skins_raw = conn.execute("SELECT COALESCE(SUM(skin_count), 0) FROM operators").fetchone()[0]
        return ops, int(skins_raw or 0)
    finally:
        conn.close()


def cmd_fetch_incremental_illusts(args: argparse.Namespace) -> int:
    from arknights_db.build.illust_focus import (
        collect_portrait_ids,
        compute_focus_map,
        fetch_portraits,
        fetch_raw_illusts,
        load_existing_focus,
        safe_illust_name,
    )
    from arknights_db.paths import (
        DIST_DIR,
        ILLUST_FOCUS_PATH,
        ILLUSTS_RAW_CACHE_DIR,
    )

    remote_raws = _load_name_list(Path(args.remote_raw_list) if args.remote_raw_list else None)
    remote_state = _load_json_dict(Path(args.remote_state) if args.remote_state else None)
    prev_pending = remote_state.get("pending_pids") or []
    existing_focus = load_existing_focus()
    all_pids = collect_portrait_ids()

    targets = select_incremental_targets(
        all_pids=all_pids,
        remote_raws=remote_raws,
        existing_focus=existing_focus,
        prev_pending=prev_pending,
        safe_name_fn=safe_illust_name,
        include_missing_raw=bool(args.include_missing_raw),
    )

    print(
        f"[ci-illust] 总计 portrait_id={len(all_pids)}, "
        f"远端原图={len(remote_raws)}, 已有锚点={len(existing_focus)}, "
        f"历史待补={len(prev_pending)}, 本次目标={len(targets)}"
    )
    if targets:
        sample = ", ".join(targets[:10])
        print(f"[ci-illust] 目标样例: {sample}{' ...' if len(targets) > 10 else ''}")

    if args.dry_run:
        summary = {
            "dry_run": True,
            "total_pids": len(all_pids),
            "target_count": len(targets),
            "targets": targets[:30],
        }
        print(json.dumps(summary, ensure_ascii=False))
        return 0

    upload_paths: list[str] = []
    next_pending: list[str] = []
    focus_changed = False

    if targets:
        before_hash = _sha256_file(ILLUST_FOCUS_PATH)
        workers = max(1, int(args.workers))
        fetch_portraits(targets, workers=workers)
        fetch_raw_illusts(targets, workers=workers)
        # 必须传全量 all_pids，避免 compute_focus_map 丢弃本地无缓存图但已有锚点的旧记录。
        compute_focus_map(all_pids, workers=max(1, min(workers, 4)))
        after_hash = _sha256_file(ILLUST_FOCUS_PATH)
        focus_changed = before_hash != after_hash

        for pid in targets:
            sname = safe_illust_name(pid)
            raw_path = ILLUSTS_RAW_CACHE_DIR / f"{sname}.png"
            has_raw = _is_nonempty_file(raw_path)
            if has_raw:
                upload_paths.append(raw_path.relative_to(ROOT_DIR).as_posix())
            else:
                next_pending.append(pid)

        if focus_changed and ILLUST_FOCUS_PATH.exists():
            upload_paths.append(ILLUST_FOCUS_PATH.relative_to(ROOT_DIR).as_posix())

    manifest_path = Path(args.upload_manifest)
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_text = "\n".join(upload_paths) + ("\n" if upload_paths else "")
    manifest_path.write_text(manifest_text, encoding="utf-8")

    op_count, skin_count = _read_db_counts(DIST_DIR / "arknights.sqlite")
    state_payload = {
        "gamedata_commit": (args.upstream_commit or "").strip(),
        "pending_pids": next_pending,
        "synced_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "target_count": len(targets),
        "uploaded_asset_count": len(upload_paths),
        "operator_count": op_count,
        "skin_count": skin_count,
    }
    state_path = Path(args.out_state)
    state_path.parent.mkdir(parents=True, exist_ok=True)
    state_path.write_text(json.dumps(state_payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(
        f"[ci-illust] 完成: 待上传文件={len(upload_paths)}, 待下轮补抓={len(next_pending)}, "
        f"focus_changed={focus_changed}"
    )
    _write_github_output(
        {
            "focus_changed": "true" if focus_changed else "false",
            "uploaded_count": str(len(upload_paths)),
            "pending_count": str(len(next_pending)),
        },
        Path(args.github_output) if args.github_output else None,
    )
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="GitHub Actions 增量数据同步脚本")
    sub = parser.add_subparsers(dest="command", required=True)

    p_check = sub.add_parser("check", help="比对上游 commit 与远端状态")
    p_check.add_argument("--upstream-commit", required=True)
    p_check.add_argument("--remote-state", default=None)
    p_check.add_argument("--force", action="store_true")
    p_check.add_argument("--github-output", default=None)

    p_build = sub.add_parser("build-and-validate", help="拉取、建库并执行强门禁质检")
    p_build.add_argument("--skip-fetch", action="store_true")

    p_ill = sub.add_parser("fetch-incremental-illusts", help="仅抓取远端缺失的新增/待补立绘")
    p_ill.add_argument("--remote-raw-list", default=None)
    p_ill.add_argument("--include-missing-raw", action="store_true")
    p_ill.add_argument("--remote-state", default=None)
    p_ill.add_argument("--upstream-commit", default="")
    p_ill.add_argument("--upload-manifest", default="dist/.upload_assets.txt")
    p_ill.add_argument("--out-state", default="dist/.last_sync_state.json")
    p_ill.add_argument("--workers", type=int, default=6)
    p_ill.add_argument("--dry-run", action="store_true")
    p_ill.add_argument("--github-output", default=None)
    return parser


def main(argv: list[str] | None = None) -> int:
    _ensure_utf8_stdout()
    args = build_parser().parse_args(argv)
    if args.command == "check":
        return cmd_check(args)
    if args.command == "build-and-validate":
        return cmd_build_and_validate(args)
    if args.command == "fetch-incremental-illusts":
        return cmd_fetch_incremental_illusts(args)
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
