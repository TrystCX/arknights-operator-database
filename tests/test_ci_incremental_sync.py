"""scripts/ci_incremental_sync.py 的隔离单元测试。"""

from __future__ import annotations

import importlib.util
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]
SCRIPT_PATH = ROOT_DIR / "scripts" / "ci_incremental_sync.py"


def _load_module():
    spec = importlib.util.spec_from_file_location("ci_incremental_sync", SCRIPT_PATH)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    sys.modules["ci_incremental_sync"] = mod
    spec.loader.exec_module(mod)
    return mod


ci = _load_module()


class TestCiIncrementalSync(unittest.TestCase):
    def test_decide_should_run_branches(self) -> None:
        self.assertEqual(
            ci.decide_should_run(
                upstream_commit="abc123",
                remote_state={"gamedata_commit": "abc123", "pending_pids": []},
                force=False,
            ),
            (False, "up_to_date"),
        )
        self.assertEqual(
            ci.decide_should_run(
                upstream_commit="def456",
                remote_state={"gamedata_commit": "abc123", "pending_pids": []},
                force=False,
            ),
            (True, "gamedata_updated"),
        )
        self.assertEqual(
            ci.decide_should_run(
                upstream_commit="abc123",
                remote_state={"gamedata_commit": "abc123", "pending_pids": ["char_x_sale#1"]},
                force=False,
            ),
            (True, "retry_pending_illusts"),
        )
        self.assertEqual(
            ci.decide_should_run(
                upstream_commit="abc123",
                remote_state={"gamedata_commit": "abc123", "pending_pids": []},
                force=True,
            ),
            (True, "manual_force"),
        )

    def test_cmd_check_writes_github_output(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            state_path = Path(tmp) / "state.json"
            out_path = Path(tmp) / "gh_out.txt"
            state_path.write_text(json.dumps({"gamedata_commit": "aaa", "pending_pids": []}), encoding="utf-8")

            rc = ci.main(
                [
                    "check",
                    "--upstream-commit",
                    "aaa",
                    "--remote-state",
                    str(state_path),
                    "--github-output",
                    str(out_path),
                ]
            )
            self.assertEqual(rc, 0)
            content = out_path.read_text(encoding="utf-8")
            self.assertIn("should_run=false", content)
            self.assertIn("reason=up_to_date", content)
            self.assertIn("upstream_commit=aaa", content)

    def test_select_incremental_targets(self) -> None:
        all_pids = ["a_1", "b_sale#2", "c_1", "d_1"]
        safe = lambda pid: pid.replace("#", "_")
        remote_raws = {"a_1.png", "c_1.png"}
        existing_focus = {"a_1": {"score": 0.9}, "b_sale#2": {"score": 0.9}, "d_1": {"score": 0.9}}

        targets_default = ci.select_incremental_targets(
            all_pids=all_pids,
            remote_raws=remote_raws,
            existing_focus=existing_focus,
            prev_pending=["b_sale#2"],
            safe_name_fn=safe,
            include_missing_raw=False,
        )
        # b_sale#2 在 pending 中，c_1 缺锚点；d_1 仅缺远端历史原图默认不触发全量补下
        self.assertEqual(targets_default, ["b_sale#2", "c_1"])

        targets_with_raw = ci.select_incremental_targets(
            all_pids=all_pids,
            remote_raws=remote_raws,
            existing_focus=existing_focus,
            prev_pending=["a_1"],
            safe_name_fn=safe,
            include_missing_raw=True,
        )
        self.assertEqual(targets_with_raw, ["a_1", "b_sale#2", "c_1", "d_1"])


if __name__ == "__main__":
    unittest.main()
