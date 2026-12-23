import tempfile
import unittest
from pathlib import Path

from baseline import affected, check_coverage, classify, publish, read, save, target


def failure(text, name="press"):
    return dict(name=name, status="Failed", failure=dict(message=text))


class BaselineTests(unittest.TestCase):
    def test_focus_does_not_hide_a_failure(self):
        now = [dict(name="press", status="Skipped", failure=None)]
        check_coverage(now, [failure("broken")], changed=True)
        self.assertEqual(now[-1]["failure"]["message"], "Test did not run: press")

    def test_failures_are_per_case_and_cause_with_multiplicity(self):
        previous = [failure("clicked"), failure("error", "[file]")]
        now = previous + [failure("clicked"), failure("different"), failure("clicked", "another")]
        self.assertEqual([old for _, old in classify(now, previous)], [True, False, False, False, False])

    def test_startup_exception_survives_disposal(self):
        a = failure('Uninitialized"uninitialized"')
        b = a.copy()
        a["logs"] = ["NSH mount: Error: missing provider"]
        b["logs"] = ["NSH mount: Error: broken button"]
        self.assertEqual(list(classify([b], [a])), [(b, False)])

    def test_affected_includes_deletions_and_new_tests(self):
        files = {"button", "composer", "new"}
        report = {k: dict(deps=[k + ".tsx"], results=[failure("assertion")]) for k in ("button", "composer", "deleted")}
        self.assertEqual(affected(files, report, ["button.tsx", "deleted"]), {"button", "new"})
        self.assertEqual(affected(files, report, ["packages/nsh/ext/src/lib.rs"]), files)
        self.assertEqual(affected(files, {}, []), files)

    def test_only_execution_inputs_invalidate_the_suite(self):
        report = {k: dict(deps=[k + ".tsx"], results=[failure("assertion")]) for k in ("button", "composer")}
        files = set(report)
        folder = "tools/nsh-lab/loop/tests/"
        for name in ("README.md", "visual_backlog.py", "test_visual_backlog.py", "test_baseline.py", "test_captures.py"):
            self.assertEqual(affected(files, report, [folder + name]), set(), name)
            self.assertEqual(affected(files, report, [folder + name, "button.tsx"]), {"button"}, name)
        for name in ("baseline.py", "engine.py", "run.py", "pool.py", "install.sh", "test_bundle.rs"):
            self.assertEqual(affected(files, report, [folder + name]), files, name)
        self.assertEqual(affected(files, report, ["packages/nsh/scripts/nsh-patches.sh"]), files)

    def test_host_errors_are_retried_and_never_published(self):
        report = {"button": dict(deps=[], results=[failure("host exited", "[file]")])}
        self.assertEqual(affected({"button"}, report, []), {"button"})
        with tempfile.TemporaryDirectory() as folder:
            with self.assertRaises(ValueError):
                publish(Path(folder), "a" * 40, report)
            self.assertEqual(read(Path(folder), "a" * 40), {})

    def test_baselines_are_revision_specific(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            report = {"button": {"results": [failure("failed")]}}
            save(target(root, "b" * 40), report)
            self.assertEqual(read(root, "b" * 40), report)
            self.assertEqual(read(root, "a" * 40), {})
            with self.assertRaises(ValueError):
                read(root, "../old")


if __name__ == "__main__":
    unittest.main()
