"""Coordinator contracts. No agent, repository or network access."""

import json
import tempfile
import subprocess
import sys
import unittest
from collections import Counter
from pathlib import Path
from unittest.mock import patch

import round as triage
import round_io as io
import round_workers


SHA = "a" * 40
MODELS = {"reviewer": "fixture/reviewer", "editor": "fixture/editor", "mechanical": "fixture/sweep"}


def roster(count=10):
    config = {"models": MODELS, "priority": [7], "include": [1]}
    rows = triage.freeze(config, [{"number": n, "head": SHA, "author": "fixture", "draft": n == 1}
                                  for n in range(1, count + 1)])
    state = {"config": config, "rows": rows, "sweep": {"stage": "done"}}
    triage.classify(state, {"rows": [{"number": n, "bucket": "review", "note": ""}
                                     for n in range(1, count + 1)]})
    return state


class WorkerSnapshotTests(unittest.TestCase):
    def test_known_pool_only_with_timeout_and_no_capacity_inference(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            inventory = home / ".agents/skills/workers-pool/SKILL.md"
            inventory.parent.mkdir(parents=True, mode=0o700)
            inventory.write_text("| | Linux VM | Windows laptop | Restricted | Other |\n"
                                 "| Use it | any time | any time | manual | any time |\n"
                                 "| SSH | `one.invalid` | `two.invalid` | `three.invalid` | `four.invalid` |\n")

            def fake(cmd, **options):
                self.assertIn("-oBatchMode=yes", cmd)
                self.assertIn("-oStrictHostKeyChecking=yes", cmd)
                self.assertLessEqual(options["timeout"], 4)
                if cmd[-2] == "two.invalid":
                    raise subprocess.TimeoutExpired(cmd, 4)
                self.assertEqual(cmd[-2], "one.invalid")
                return subprocess.CompletedProcess(cmd, 0, "reachable\n1234\n2.0\n")

            with patch.object(Path, "home", return_value=home), patch.object(round_workers, "POOL", inventory), \
                    patch.object(subprocess, "run", side_effect=fake) as ssh:
                snapshot = round_workers.snapshot()
                self.assertEqual(ssh.call_count, 2)
                self.assertTrue(snapshot["checkedAt"])
                self.assertEqual([r["reach"] for r in snapshot["workers"]], ["reachable", "timeout"])
                self.assertEqual(snapshot["workers"][0]["capacity"], "unknown")
                inventory.unlink()
                self.assertEqual(round_workers.snapshot()["workers"], [])
                self.assertEqual(ssh.call_count, 2)


class RoundTests(unittest.TestCase):
    def test_definitive_rejections_release_the_local_owner(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            plan = home / "config.json"
            triage.save(plan, {"models": MODELS})
            for count, message in [(178, "1603 job IDs"), (2, "invalid proposal")]:
                snapshot = [dict(number=n, head=SHA, author="fixture", draft=False) for n in range(1, count + 1)]

                def refuse(action, **request):
                    if action == "check":
                        return {"name": request["script"].split("name: '")[1].split("'")[0], "round": True}
                    raise io.Refused("invalid proposal")

                with patch.object(triage, "HOME", home), patch.object(sys, "argv", ["round", "start", str(plan)]), \
                        patch.object(io, "require_session"), patch.dict(triage.os.environ, OPENCODE_SESSION_ID="fixture"), \
                        patch.object(io, "snapshot", return_value=snapshot), patch.object(io, "workflow", side_effect=refuse) as action, \
                        patch.object(triage.os, "umask"), self.assertRaisesRegex(ValueError, message):
                    triage.main()
                self.assertEqual(action.call_count, 0 if count == 178 else 2)
                self.assertFalse((home / "active").exists())

    def test_notice_retry_only_acknowledges_the_original_batch(self):
        state = roster(3)
        state["run"] = "wf_fixture"
        for n in ("2", "3"):
            state["rows"][n]["history"] = [dict(stage="Verdict", run="wf_fixture", attempt=1)]
        with tempfile.TemporaryDirectory() as tmp, patch.object(triage.time, "time", return_value=100) as clock:
            owner = triage.Round(Path(tmp), state)
            triage.queue(state["rows"]["2"], "red")
            with patch.object(owner, "advance", side_effect=[False, True, True]) as advance:
                self.assertTrue(owner.notify(self.control))
                triage.queue(state["rows"]["3"], "Push")
                clock.return_value = 110
                self.assertTrue(owner.notify(self.control))
                self.assertEqual(advance.call_args_list[0], advance.call_args_list[1])
                clock.return_value = 169
                self.assertTrue(owner.notify(self.control))
                self.assertEqual(advance.call_count, 2)
                clock.return_value = 170
                self.assertFalse(owner.notify(self.control))
                advance.assert_called_with({"needs": {"sequence": 2, "jobs": ["Verdict-3-1"]}})

    def test_packed_round_preserves_each_assignment_and_rejects_overflow(self):
        for count in (134, 177, 178):
            state = roster(count + 2)
            state["rows"]["2"]["stage"] = "skip"
            state["script"] = "fixture"
            if count == 178:
                with self.assertRaisesRegex(ValueError, "1603 job IDs"):
                    triage.proposal(state, "a" * 32)
                continue
            groups = triage.proposal(state, "a" * 32)["roundPlan"]
            self.assertEqual(len(groups), 7 if count == 134 else 8)
            assignments = {}
            for group in groups:
                parts = group.get("parts", [group])
                self.assertLessEqual(sum(len(part["keys"]) for part in parts), 200)
                for part in parts:
                    for job in part["keys"]:
                        self.assertNotIn(job, assignments)
                        assignments[job] = (part["agent"], part["model"], part["lane"])
            self.assertEqual(len(assignments), count * 9 + 1)
            for n in range(3, count + 3):
                for attempt in range(1, 4):
                    self.assertEqual(assignments[f"Verdict-{n}-{attempt}"], ("review-pr", MODELS["reviewer"], "light"))
                    self.assertEqual(assignments[f"Review-{n}-{attempt}"], ("review-changes", MODELS["reviewer"], "light"))
                for job in (f"Fix-{n}-1", f"Fix-{n}-2", f"Apply-{n}-1"):
                    self.assertEqual(assignments[job], ("build", MODELS["editor"], "edit"))

    def test_lost_admission_response_reattaches_without_a_second_write(self):
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            state = {**roster(), "script": "fixture"}
            name = "pr-triage-" + directory.name
            with patch.object(io, "workflow", side_effect=[
                    {"round": True, "name": name}, TimeoutError(), {"runs": [{"name": name, "runId": "wf_existing"}]},
                    {"state": "running", "agents": []}]) as workflow:
                with self.assertRaisesRegex(ValueError, "Admission uncertain"):
                    triage.Round(directory, state).admit()
                restored = triage.read(directory / "state.json")
                triage.Round(directory, restored).admit()
                self.assertEqual(restored["run"], "wf_existing")
                self.assertEqual([call.args[0] for call in workflow.call_args_list], ["check", "run", "list", "advance"])

    def setUp(self):
        workers = patch.object(round_workers, "targets", return_value={})
        workers.start()
        self.addCleanup(workers.stop)
        self.control = {"paused": False, "drain": False, "hold": [], "authority": {}}

    def test_draft_exclusion_priority_and_independent_capacity(self):
        state = roster(107)
        rows = state["rows"]
        self.assertEqual(rows["1"]["stage"], "draft")
        self.assertEqual(triage.ready(state, self.control, 0)[0]["number"], 7)
        for n, stage in enumerate(["Fix", "Apply", "Fix", "Review", "Verdict"], 2):
            triage.queue(rows[str(n)], stage)
        rows["2"]["active"] = "Fix-2-1"
        rows["5"]["active"] = "Review-5-1"
        jobs = triage.ready(state, self.control, 0)
        self.assertEqual(sum(r["stage"] in triage.LIGHT for r in jobs), 5)
        self.assertEqual([r["number"] for r in jobs if r["stage"] in triage.EDIT], [3])
        self.control["drain"] = True
        self.assertEqual({r["number"] for r in triage.ready(state, self.control, 0)}, {3, 6})
        self.control["paused"] = True
        self.assertFalse(triage.ready(state, self.control, 0))

    def test_grants_are_source_and_operation_specific(self):
        state = roster()
        triage.queue(state["rows"]["2"], "Push")
        triage.queue(state["rows"]["3"], "Merge")
        self.control.update(drain=True, authority={"push": {"2": SHA}, "decision": "explicit fixture"})
        self.assertEqual([r["number"] for r in triage.ready(state, self.control, 0)], [2])
        with self.assertRaises(ValueError):
            triage.validate_grants({"push": {"2": "b" * 40}, "decision": "fixture"}, state["rows"])

    def test_empty_list_and_missing_session_fail_before_io(self):
        with self.assertRaisesRegex(ValueError, "Empty prs"):
            triage.freeze({"models": MODELS, "prs": []}, list(roster()["rows"].values()))
        with patch.dict(io.os.environ, {}, clear=True), self.assertRaisesRegex(SystemExit, "managed OpenChamber"):
            io.workflow("check")

    def test_autonomous_finish_leaves_clean_heads_alone(self):
        state = roster()
        state["config"]["finishActionable"] = True
        for number, verdict, stage in [(2, "MERGE", "CI"), (3, "MERGE-THEN-FIX", "Prepare"),
                                      (4, "PUSH-BACK", "Prepare"), (5, "DECLINE", "DECLINE")]:
            row = state["rows"][str(number)]
            triage.transition(state, row, "Verdict", dict(number=number, head=SHA, blocker="", productQuestion="",
                              needsHands="", dependencies=[], readyAction="go", verdict=verdict))
            self.assertEqual(row["stage"], stage)
        self.assertEqual(state["rows"]["2"]["commit"], SHA)

    def test_failed_candidate_needs_a_new_lease_and_separate_grants(self):
        state = roster()
        row = state["rows"]["2"]
        first, second = "b" * 40, "c" * 40
        row.update(commit=first, reviewed="d" * 40, verified=first)
        self.control["authority"] = {"push": {"2": SHA}, "merge": {"2": SHA}}
        triage.transition(state, row, "CI", {"failed": ["lint"], "commit": first})
        self.assertEqual(row["stage"], "red")
        resolution = dict(action="repair", brief="fix lint", head=SHA, commit=first)
        with self.assertRaises(ValueError):
            triage.decide(state, {"2": {**resolution, "commit": SHA}})
        triage.decide(state, {"2": resolution})
        self.assertEqual(row["stage"], "Prepare")
        self.assertEqual(row["previous"], first)
        self.assertNotIn("verified", row)
        self.assertNotIn("reviewed", row)
        with self.assertRaises(ValueError):
            triage.transition(state, row, "Validate", (first, False))
        triage.transition(state, row, "Validate", (second, False))
        self.assertFalse(triage.authorized(row, self.control))
        self.control["authority"]["retryPush"] = {"2": SHA}
        self.assertTrue(triage.authorized(row, self.control))
        triage.transition(state, row, "Push", None)
        self.assertEqual(row["stage"], "CI")
        with self.assertRaises(ValueError):
            triage.transition(state, row, "CI", {"failed": ["lint"], "commit": first})
        state["config"]["repairCI"] = True
        triage.transition(state, row, "CI", {"failed": ["lint"], "commit": second})
        self.assertEqual(row["stage"], "red")
        with self.assertRaises(ValueError):
            triage.decide(state, {"2": {**resolution, "commit": second}})
        triage.transition(state, row, "CI", "green")
        self.assertFalse(triage.authorized(row, self.control))

    def test_only_consecutive_transport_errors_exhaust_ci(self):
        state = roster()
        row = state["rows"]["2"]
        triage.queue(row, "CI")
        with tempfile.TemporaryDirectory() as temp:
            driver = triage.Round(Path(temp), state)
            for value in ["pending"] * 3 + [None, None, "pending", None, None]:
                driver.end(driver.begin(row), value, error=None if value else "transport")
                self.assertEqual(row["stage"], "CI")
            driver.end(driver.begin(row), error="transport")
            self.assertEqual(row["stage"], "blocked")

    def test_per_pr_transport_failure_does_not_block_other_ci(self):
        response = '{"data":{"repository":{"p2":{},"p3":{}}}}'
        with patch.object(io, "run", return_value=response), patch.object(
                io, "checks", side_effect=[io.TransportError("artifact API"), "green"]):
            answers = io.batch([{"number": 2}, {"number": 3}])
        self.assertIsInstance(answers[2], io.TransportError)
        self.assertEqual(answers[3], "green")

    def test_wait_for_authority_keeps_the_approved_run(self):
        state = roster(2)
        state["run"] = "wf_fixture"
        row = state["rows"]["2"]
        row["commit"] = SHA
        triage.queue(row, "Merge")
        with tempfile.TemporaryDirectory() as tmp, patch.object(
                io, "workflow", return_value={"state": "running", "agents": []}) as workflow, patch.object(
                triage, "local", return_value=SHA) as local:
            directory = Path(tmp)
            triage.save(directory / "control.json", self.control)
            triage.Round(directory, state).drive()
            self.assertTrue(state["waitingForLead"])
            local.assert_not_called()
            self.control["authority"] = {"decision": "fixture", "merge": {"2": SHA}}
            triage.save(directory / "control.json", self.control)
            triage.Round(directory, state).drive()
            self.assertEqual(row["stage"], "merged")
            self.assertTrue(all(c.args == ("advance",) for c in workflow.call_args_list))
            workflow.assert_called_with("advance", runId="wf_fixture",
                                        args={"close": True, "outcomes": [[1, "draft"], [2, "merged"]]})

    def test_reconcile_preparation_and_commit_from_disk(self):
        state = roster()
        row = state["rows"]["2"]
        base, tree, commit = "b" * 40, "c" * 40, "d" * 40
        row.update(branch="topic", repo="fixture/openchamber", fixed={"tree": tree}, reviewed=tree)
        with tempfile.TemporaryDirectory() as temp, patch.object(io, "ROOT", Path(temp)):
            directory = Path(temp)
            artifacts = directory / "st-2"
            artifacts.mkdir()
            (artifacts / "cur.txt").write_text(f"fixture topic true {SHA}")
            triage.queue(row, "Prepare")
            driver = triage.Round(directory, state)
            driver.begin(row)
            driver.checkpoint()
            (artifacts / "prepared.txt").write_text(f'{row["preparation"]} {base} index files')
            def run(*args, **kwargs):
                if args[0] == "bash":
                    self.assertEqual(args[2], "--fingerprint")
                    return "index files"
                if args[-1] == "HEAD" and args[1] == "rev-parse":
                    return commit if list(artifacts.glob("pending-ci-*")) else base
                return {"symbolic-ref": "refs/heads/pr2", "rev-parse": tree if args[-1] == "HEAD^{tree}" else SHA,
                        "diff": "src/a", "log": "fixture", "rev-list": f"{commit} {base}", "status": ""}[args[1]]
            with patch.object(io, "run", run):
                recovered = triage.Round(directory, triage.read(directory / "state.json"))
                recovered.recover()
                row = recovered.state["rows"]["2"]
                self.assertEqual(row["stage"], "Fix")
                triage.queue(row, "Validate")
                recovered.begin(row)
                recovered.checkpoint()
                receipt = {"number": 2, "commit": commit, "tree": tree, "base": base, "reviewed": True,
                           "status": "PENDING_CI", "source": {"lease": SHA, "repository": row["repo"], "ref": "refs/heads/topic"}}
                triage.save(artifacts / f"pending-ci-{commit}.json", receipt)
                resumed = triage.Round(directory, triage.read(directory / "state.json"))
                resumed.recover()
                self.assertEqual(resumed.state["rows"]["2"]["stage"], "Push")
                self.assertEqual(resumed.state["rows"]["2"]["commit"], commit)
                with self.assertRaises(ValueError):
                    io.reconcile({**row, "preparation": "another-round"})

    def test_prepared_source_must_be_the_snapshot_repository_and_open_to_us(self):
        base = "b" * 40
        row = {"number": 2, "head": SHA, "branch": "topic", "preparation": "token", "stage": "Validate"}
        cases = [("fixture/renamed", "fixture/renamed", "true", True), ("fixture", "fixture/openchamber", "true", True),
                 ("openchamber", io.REPO, "false", True),
                 ("fixture/renamed", "fixture/renamed", "false", False),
                 ("fixture", "fixture/openchamber", "false", False),
                 ("openchamber/renamed", "openchamber/renamed", "false", False),
                 ("fixture/renamed", "fixture/other", "true", False), ("fixture", "fixture/renamed", "true", False),
                 ("fixture/renamed", io.REPO, "true", False)]
        with tempfile.TemporaryDirectory() as temp, patch.object(io, "ROOT", Path(temp)), patch.object(
                io, "run", side_effect=lambda *args, **_: "refs/heads/pr2" if args[1] == "symbolic-ref" else SHA):
            state = Path(temp) / "st-2"
            state.mkdir()
            (state / "prepared.txt").write_text(f"token {base} index files")
            for source, repo, allowed, accepted in cases:
                with self.subTest(source=source, repo=repo, allowed=allowed):
                    (state / "cur.txt").write_text(f"{source} topic {allowed} {SHA}")
                    if accepted:
                        self.assertEqual(io.prepared({**row, "repo": repo}), base)
                    else:
                        with self.assertRaisesRegex(ValueError, "Prepared source differs"):
                            io.prepared({**row, "repo": repo})

    def test_same_repository_preparation_needs_write_permission_first(self):
        row = {"number": 2, "head": SHA, "branch": "topic", "repo": io.REPO, "author": "fixture"}
        for permission, message in (("READ", "No write permission"), (None, "No write permission"),
                                    ("WRITE", "contributor's identity"), ("MAINTAIN", "contributor's identity"),
                                    ("ADMIN", "contributor's identity")):
            # The refused author stops an allowed preparation before it touches a worktree.
            answer = json.dumps({"data": {"repository": {"viewerPermission": permission}}})
            with self.subTest(permission=permission), patch.object(io, "run", return_value=answer), \
                    patch.object(io, "api", return_value={"author": {"login": "other"}}):
                with self.assertRaisesRegex(ValueError, message):
                    io.prepare(row)

    def test_resume_does_not_resend_a_push(self):
        with tempfile.TemporaryDirectory() as temp, patch.object(io, "pending") as pending:
            intent = Path(temp) / "intent"
            intent.write_text(SHA)
            row = {"number": 2, "commit": SHA}
            io.publish(row, lambda: None, intent)
            pending.assert_called_once_with(row, "--confirm-only")

    def test_no_commit_for_an_index_changed_after_apply(self):
        state = roster()
        row = state["rows"]["2"]
        row.update(base=SHA, fixed={"tree": SHA}, history=[{"stage": "Apply"}])
        with self.assertRaises(ValueError):
            triage.transition(state, row, "Review", {"tree": "b" * 40, "findings": [], "blocker": ""})
        self.assertNotIn("reviewed", row)

    def test_manual_proof_releases_only_the_verified_candidate_after_green_ci(self):
        state = roster()
        row = state["rows"]["2"]
        row.update(commit="b" * 40, fixed={"notes": "ordinary note", "needsHands": "check restart"})
        triage.transition(state, row, "CI", "green")
        self.assertEqual(row["stage"], "evidence")
        resolution = {"head": SHA, "brief": "observed restart", "action": "verified", "commit": SHA}
        with self.assertRaises(ValueError):
            triage.decide(state, {"2": resolution})
        triage.decide(state, {"2": {**resolution, "commit": row["commit"]}})
        self.assertEqual(row["stage"], "CI")
        triage.transition(state, row, "CI", "green")
        self.assertEqual(row["stage"], "Merge")
        row["commit"] = "c" * 40
        triage.transition(state, row, "CI", "green")
        self.assertEqual(row["stage"], "evidence")

    def test_missing_and_failed_checks_cannot_merge(self):
        suite = {"commit": {"oid": SHA}, "app": {"slug": "github-actions"},
                 "workflowRun": {"workflow": {"databaseId": 33}}}
        nodes = [{"__typename": "CheckRun", "name": job, "status": "COMPLETED", "conclusion": "SUCCESS",
                  "checkSuite": suite} for job in io.CHECKS]
        contexts = {"nodes": nodes, "pageInfo": {"hasNextPage": False}}
        commit = {"oid": SHA, "statusCheckRollup": {"state": "SUCCESS", "contexts": contexts}}
        pr = {"number": 2, "headRefOid": SHA, "state": "OPEN", "isDraft": False, "baseRefName": "main",
              "commits": {"nodes": [{"commit": commit}]}}
        row = {"number": 2, "commit": SHA, "mobile": False}
        with patch.object(io, "workflow_id", return_value=33):
            self.assertEqual(io.checks(row, pr), "green")
            nodes[0]["conclusion"] = "FAILURE"
            nodes[1]["status"] = "QUEUED"
            self.assertEqual(io.checks(row, pr), "red")
            nodes.reverse()
            self.assertEqual(io.checks(row, pr), "red")
            nodes.reverse()
            nodes.pop(0)
            self.assertEqual(io.checks(row, pr), "pending")
            pr["headRefOid"] = "c" * 40
            with self.assertRaises(ValueError):
                io.checks(row, pr)

    def test_slow_priority_review_does_not_gate_publication_or_continuations(self):
        state = roster(107)
        state["script"] = triage.WORKFLOW.read_text()
        state["config"]["finish"] = list(range(2, 108))
        grants = {str(n): SHA for n in range(2, 108)}
        self.control.update(authority={"push": grants, "merge": grants, "decision": "fixture"})
        calls, proposals, published = [], {}, []
        ticks = Counter()

        def workflows(action, **request):
            if action == "check":
                return {"name": request["script"].split("name: '")[1].split("'")[0], "round": True}
            if action == "run":
                key = str(len(proposals))
                proposals[key] = {job for group in request["roundPlan"]
                                  for part in group.get("parts", [group]) for job in part["keys"]}
                return {"runId": key}
            self.assertEqual(action, "advance")
            jobs = request["args"].get("release", [])
            self.assertLessEqual(len(jobs), 8)
            self.assertTrue(set(jobs) <= proposals[request["runId"]])
            calls.extend(jobs)
            agents = []
            for job in request["args"].get("read", []):
                ticks[job] += 1
                if job == "Verdict-7-1" and not published and ticks[job] < 100:
                    continue
                agents.append({"job": job, "state": "completed", "result": answer(job)})
            return {"state": "running", "agents": agents}

        def answer(job):
            _, number, _ = job.split("-")
            result = {"number": int(number), "head": SHA, "tree": SHA, "base": SHA, "blocker": "",
                      "verdict": "MERGE-THEN-FIX", "productQuestion": "", "dependencies": [],
                      "needsHands": "", "readyAction": "fix", "findings": []}
            return result

        def local(_, row, stage):
            if stage == "Merge":
                published.append(row["number"])
            return {"Inspect": ("same", False), "Prepare": SHA, "Validate": ("b" * 40, False)}.get(stage)

        with tempfile.TemporaryDirectory() as tmp, patch.object(io, "workflow", workflows), \
                patch.object(io, "batch", lambda rows: {r["number"]: "green" for r in rows}), \
                patch.object(triage, "local", local), patch.object(triage.time, "sleep", lambda _: None):
            directory = Path(tmp)
            triage.save(directory / "control.json", self.control)
            triage.Round(directory, state).drive()
        self.assertGreater(len(calls), 200)
        self.assertEqual(len(proposals), 1)
        self.assertEqual(len(calls), len(set(calls)))
        self.assertLess(ticks["Verdict-7-1"], 100)
        self.assertNotEqual(published[0], 7)
        self.assertCountEqual(published, range(2, 108))
