"""Local regression fixtures; no GitHub requests or git remotes."""

import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch


SCRIPTS = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location("push_pending", SCRIPTS / "push-pending.py")
pending = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(pending)


class PendingTests(unittest.TestCase):
    def setUp(self):
        root = tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.root = Path(root.name)
        self.wt = self.root / "wt-9"
        self.state = self.root / "st-9"
        self.wt.mkdir()
        self.state.mkdir()
        self.git("init", "-q")
        self.git("config", "user.name", "Fixture Author")
        self.git("config", "user.email", "fixture@example.test")
        self.git("config", "commit.gpgsign", "false")
        self.git("commit", "-qm", "Base", "--allow-empty")
        self.base = self.git("rev-parse", "HEAD")
        (self.wt / "fixture").write_text("reviewed change\n")
        self.git("add", "fixture")
        self.git("commit", "-qm", "Reviewed change")
        self.commit = self.git("rev-parse", "HEAD")
        self.git("branch", "pr9-head", self.commit)
        (self.state / "cur.txt").write_text(f"example branch true {self.commit}\n")
        self.receipt = {
            "number": 9, "status": "PENDING_CI", "reviewed": True, "base": self.base,
            "tree": self.git("rev-parse", "HEAD^{tree}"), "commit": self.commit,
            "author": "Fixture Author <fixture@example.test>", "subject": "Reviewed change",
            "authorComment": "", "notes": "", "closes": [], "declined": [],
            "source": {"repository": "example/openchamber", "ref": "refs/heads/branch", "lease": self.commit},
        }
        self.path = self.state / f"pending-ci-{self.commit}.json"

    def git(self, *args):
        return pending.run("git", "-c", "core.hooksPath=/dev/null", *args, cwd=self.wt)

    def test_missing_or_changed_prepared_source_stops_before_network(self):
        for source in (None, {"repository": "example/openchamber", "ref": "refs/heads/branch",
                              "lease": self.base},
                       {**self.receipt["source"], "repository": "different/openchamber"},
                       {**self.receipt["source"], "ref": "refs/heads/other"}):
            with self.subTest(source=source), patch.object(pending, "ROOT", self.root), \
                    patch.object(pending, "github") as github:
                self.path.write_text(json.dumps({**self.receipt, "source": source}))
                with self.assertRaisesRegex(ValueError, "prepared .*source|source differs"):
                    pending.process(9, self.commit, True)
                github.assert_not_called()

    def test_requires_canonical_pr_target(self):
        pr = self.live(self.commit)["pullRequest"]
        pending.checked_pr(9, "example", "branch", {"pullRequest": pr})
        for draft in (True, None):
            with self.assertRaisesRegex(ValueError, "draft"):
                pending.checked_pr(9, "example", "branch", {"pullRequest": {**pr, "isDraft": draft}})
        for ref, repo in (("other", pending.REPO), ("main", "example/openchamber")):
            pr["baseRef"] = {"name": ref, "repository": {"nameWithOwner": repo}}
            with self.assertRaisesRegex(ValueError, "no longer targets"):
                pending.checked_pr(9, "example", "branch", {"pullRequest": pr})

    def live(self, head, branch="branch", main=None):
        return {
            "ref": {"target": {"__typename": "Commit", "oid": main or self.base}},
            "pullRequest": {
                "number": 9, "state": "OPEN", "isDraft": False, "maintainerCanModify": True,
                "headRefName": branch, "headRefOid": head,
                "headRepository": {"nameWithOwner": "example/openchamber", "isArchived": False,
                                   "owner": {"__typename": "User"}},
                "baseRef": {"name": "main", "repository": {"nameWithOwner": pending.REPO}},
            },
        }

    def test_main_must_be_known_and_exclude_candidate(self):
        self.git("commit", "-qm", "After candidate", "--allow-empty")
        descendant = self.git("rev-parse", "HEAD")
        for main in (self.base, self.commit, descendant, "f" * 40, None):
            repository = {"ref": {"target": {"__typename": "Commit", "oid": main}}}
            with self.subTest(main=main):
                if main == self.base:
                    pending.check_main(self.git, self.receipt, repository)
                else:
                    with self.assertRaises(ValueError):
                        pending.check_main(self.git, self.receipt, repository)

    def repeat_candidate(self):
        (self.wt / "fixture").write_text("follow-up review\n")
        self.git("add", "fixture")
        self.git("commit", "-qm", "Second reviewed commit")
        commit = self.git("rev-parse", "HEAD")
        tree = self.git("rev-parse", "HEAD^{tree}")
        (self.state / "pushed.txt").write_text(self.commit + "\n")
        self.path.write_text("old receipt stays untouched")
        return commit, tree

    def test_repeat_receipt_and_push_confirm_exact_branch_without_polling(self):
        commit, tree = self.repeat_candidate()
        remote_head = self.commit
        pushes = []

        def local_git(*args):
            nonlocal remote_head
            if args[0] == "ls-remote":
                return f"{remote_head}\trefs/heads/branch"
            if args[0] == "push":
                pushes.append(args)
                remote_head = commit
                return ""
            return self.git(*args)

        with patch.object(pending, "ROOT", self.root), \
                patch.object(pending, "worktree_git", return_value=local_git), \
                patch.object(pending, "github", side_effect=lambda _: self.live(remote_head)) as github:
            pending.reissue(9, commit, tree, self.base, self.commit, self.wt, self.receipt)
            self.assertEqual(github.call_count, 1)
            self.assertIn("PUSHED; FORK BRANCH CONFIRMED", pending.process(9, commit, True))
            self.assertEqual(github.call_count, 2)
        self.assertEqual(len(pushes), 1)
        self.assertIn(f"--force-with-lease=refs/heads/branch:{self.commit}", pushes[0])
        self.assertEqual((self.state / "pushed.txt").read_text().strip(), commit)
        self.assertEqual(self.path.read_text(), "old receipt stays untouched")
        self.assertEqual((self.state / "cur.txt").read_text(), f"example branch true {self.commit}\n")
        self.assertEqual(self.git("rev-parse", "pr9-head"), self.commit)

    def test_repeat_refuses_changed_branch_or_stale_lease(self):
        commit, tree = self.repeat_candidate()
        with patch.object(pending, "ROOT", self.root), \
                patch.object(pending, "check_remote_ref") as remote_ref, \
                patch.object(pending, "github", return_value=self.live(self.commit)):
            pending.reissue(9, commit, tree, self.base, self.commit, self.wt, self.receipt)
            remote_ref.reset_mock()
            with patch.object(pending, "github", return_value=self.live(self.commit, branch="renamed")):
                with self.assertRaisesRegex(ValueError, "branch or repository differs"):
                    pending.process(9, commit, True)
            with patch.object(pending, "github", return_value=self.live(self.base)):
                with self.assertRaisesRegex(ValueError, "HEAD changed"):
                    pending.process(9, commit, True)
            (self.state / "pushed.txt").write_text(self.base + "\n")
            with self.assertRaisesRegex(ValueError, "previous push differs"):
                pending.process(9, commit, True)
            remote_ref.assert_not_called()

    def test_confirm_only_records_exact_sha_without_retrying_push(self):
        commit, tree = self.repeat_candidate()
        with patch.object(pending, "ROOT", self.root), \
                patch.object(pending, "check_remote_ref"), \
                patch.object(pending, "github", return_value=self.live(self.commit)):
            pending.reissue(9, commit, tree, self.base, self.commit, self.wt, self.receipt)

        branch_head = self.commit

        def local_git(*args):
            self.assertNotEqual(args[0], "push")
            if args[0] == "ls-remote":
                return f"{branch_head}\trefs/heads/branch"
            return self.git(*args)

        with patch.object(pending, "ROOT", self.root), \
                patch.object(pending, "worktree_git", return_value=local_git), \
                patch.object(pending, "github", return_value=self.live(self.commit)):
            with self.assertRaisesRegex(ValueError, "PR HEAD changed"):
                pending.process(9, commit, False, confirm_only=True)
            with patch.object(pending, "github", return_value=self.live(commit)):
                with self.assertRaisesRegex(ValueError, "Remote branch does not match"):
                    pending.process(9, commit, False, confirm_only=True)
                self.assertEqual((self.state / "pushed.txt").read_text().strip(), self.commit)
                branch_head = commit
                self.assertIn("PR HEAD AND FORK BRANCH CONFIRMED",
                              pending.process(9, commit, False, confirm_only=True))
        self.assertEqual((self.state / "pushed.txt").read_text().strip(), commit)

    def test_empty_delta_is_refused(self):
        self.git("commit", "-qm", "Empty", "--allow-empty")
        empty = self.git("rev-parse", "HEAD")
        with self.assertRaisesRegex(ValueError, "empty delta"):
            pending.check_local(self.git, 9, {**self.receipt, "commit": empty, "base": self.commit}, self.commit)

    @unittest.skipUnless(shutil.which("jq"), "requires jq to validate the producer")
    def test_jq_failure_never_publishes_pending_receipt(self):
        self.git("reset", "--soft", self.base)
        metadata = json.dumps({key: self.receipt[key] for key in
                               ("reviewed", "subject", "authorComment", "closes", "notes", "declined")})
        actual_jq = shutil.which("jq")
        bin_dir = self.root / "bin"
        bin_dir.mkdir()
        shim = bin_dir / "jq"
        shim.write_text(
            '#!/bin/sh\n'
            'case "$1" in\n'
            '  -e) printf "{\\"status\\":\\"PENDING_CI\\"}\\n"; echo "fixture jq write failed" >&2; exit 2 ;;\n'
            '  *) exec "$REAL_JQ" "$@" ;;\n'
            'esac\n'
        )
        shim.chmod(0o700)
        result = subprocess.run(
            ["bash", str(SCRIPTS / "staged-finish.sh"), "commit", str(self.wt), str(self.state),
             "fresh", self.base, self.receipt["tree"], "9"],
            input=metadata, text=True, capture_output=True, check=False,
            env={**os.environ, "PATH": f"{bin_dir}:{os.environ['PATH']}", "REAL_JQ": actual_jq},
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("fixture jq write failed", result.stderr)
        self.assertNotEqual(self.git("rev-parse", "HEAD"), self.base)
        self.assertNotIn("PENDING_CI", result.stdout)
        self.assertEqual(list(self.state.glob("*pending-ci*")), [])


if __name__ == "__main__":
    unittest.main()
