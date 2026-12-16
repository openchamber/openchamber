#!/usr/bin/env python3
"""One local owner for PR review, preparation, publication and CI."""

import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import time
import uuid
from concurrent.futures import ThreadPoolExecutor, wait, FIRST_COMPLETED

import round_io as io
import round_workers
from round_io import require


HOME = io.ROOT / "rounds"
WORKFLOW = Path(".openchamber/workflows/pr-triage.js")
AGENTS = {"Sweep", "Verdict", "Fix", "Review", "Apply"}
LIGHT = {"Sweep", "Inspect", "Verdict", "Review"}
EDIT = {"Prepare", "Fix", "Apply", "Validate", "Check"}
LOCAL = {"Inspect", "Prepare", "Check", "Validate", "Push", "Merge", "CI"}
CAPACITY = {"light": 6, "edit": 2, "Push": 2, "Merge": 1, "CI": 1}


def lane(stage):
    return "light" if stage in LIGHT else "edit" if stage in EDIT else stage


def save(path, value):
    temp = path.with_suffix(".tmp")
    with temp.open("w") as stream:
        json.dump(value, stream, ensure_ascii=False)
        stream.flush()
        os.fsync(stream.fileno())
    temp.replace(path)


def read(path):
    return json.loads(path.read_text())


def freeze(config, snapshot):
    require(set(config) <= {"prs", "include", "skip", "priority", "finish", "briefs", "models", "authority",
                            "finishActionable", "repairCI"},
            "Unknown configuration field")
    require(all(type(config.get(k, False)) is bool for k in ("finishActionable", "repairCI")), "Expected boolean mandate")
    models = config["models"]
    require(set(models) == {"reviewer", "editor", "mechanical"}
            and all(isinstance(v, str) and "/" in v for v in models.values())
            and models["reviewer"].split("#")[0] != models["editor"].split("#")[0], "Invalid models")
    for key in ("prs", "include", "finish", "priority"):
        require(isinstance(config.get(key, []), list) and all(type(n) is int and n > 0 for n in config.get(key, [])),
                f"Invalid {key}")
    require(len({r["number"] for r in snapshot}) == len(snapshot), "Duplicate PR in snapshot")
    skip = {str(item).lower() for item in config.get("skip", [])}
    selected = set(config.get("prs", []))
    require("prs" not in config or selected, "Empty prs: omit prs to select all open PRs")
    rows = {}
    for item in snapshot:
        n = item["number"]
        require(type(n) is int and n > 0 and io.SHA.fullmatch(item["head"]), "Invalid snapshot")
        if selected and n not in selected:
            continue
        status = "draft" if item["draft"] is not False else "skip" if (
            str(n) in skip or item["author"].lower() in skip) else "unclassified"
        rows[str(n)] = {**item, "stage": status, "history": []}
    require(not selected.difference(int(n) for n in rows), "Requested PR absent from open snapshot")
    require(isinstance(config.get("briefs", {}), dict) and set(config.get("briefs", {})) <= rows.keys(), "Unknown brief")
    return rows


def validate_grants(grants, rows):
    require(isinstance(grants, dict) and set(grants) <= {"push", "merge", "retryPush", "retryMerge", "decision"}, "Unknown grant")
    if grants:
        require(isinstance(grants.get("decision"), str) and grants["decision"].strip(), "Name the explicit approval")
    for key in ("push", "merge", "retryPush", "retryMerge"):
        require(isinstance(grants.get(key, {}), dict), "Expected exact PR to source SHA mapping")
        for number, sha in grants.get(key, {}).items():
            require(number in rows and rows[number]["head"] == sha and rows[number]["draft"] is False,
                    f"Approval does not match frozen PR {number}")


def queue(row, stage, reason=""):
    row.update(stage=stage, queued=time.time(), reason=reason)


def authorized(row, control):
    stage = row["stage"]
    grant = "retry" + stage if row.get("repair") else stage.lower()
    return control["authority"].get(grant, {}).get(str(row["number"])) == row["head"]


def start_repair(row):
    require(not row.get("repair") and row.get("failure", {}).get("commit") == row["commit"], "No fresh CI repair available")
    require(sum(h["stage"] == "Review" for h in row["history"]) < 3, "Review budget exhausted")
    row["repair"] = row["commit"]
    if row["commit"] != row["head"]:
        row["previous"] = row["commit"]
        row["priorReview"] = row.pop("reviewed")
    row.pop("since", None)
    row.pop("verified", None)
    queue(row, "Prepare")


def decide(state, decisions):
    for key, decision in decisions.items():
        row = state["rows"][key]
        if row.get("resolution") == decision:
            continue
        require(row["stage"] in ("decision", "evidence", "red") and not row.get("active")
                and decision["head"] == row["head"] and decision["brief"].strip(), "Unexpected resolution")
        action = decision["action"]
        if action == "defer":
            queue(row, "deferred")
        elif row["stage"] == "red":
            require(decision.get("commit") == row["commit"], "Failed SHA mismatch")
            if action == "repair":
                row["repairBrief"] = decision["brief"]
                start_repair(row)
            else:
                require(action == "recheck" and not row.get("rechecked"), "Only one CI recheck per candidate")
                row["rechecked"] = True
                row.pop("since", None)
                queue(row, "CI")
        elif row["stage"] == "evidence":
            require(action == "verified" and decision["commit"] == row["commit"], "Evidence SHA mismatch")
            row["verified"] = row["commit"]
            row.pop("since", None)
            queue(row, "CI")
        else:
            require(action in ("finish", "review"), "Re-review the resolved decision first")
            state["config"].setdefault("briefs", {})[key] = decision["brief"]
            if action == "finish":
                state["config"].setdefault("finish", []).append(row["number"])
            queue(row, "Inspect")
        row["resolution"] = decision


def classify(state, answer):
    rows, config = state["rows"], state["config"]
    order = config.get("priority", [])
    require(len(answer["rows"]) == len(rows) and {str(r["number"]) for r in answer["rows"]} == rows.keys(),
            "Incomplete or duplicate sweep")
    for index, result in enumerate(answer["rows"]):
        key = str(result["number"])
        row = rows[key]
        n = row["number"]
        row["rank"] = order.index(n) if n in order else len(order) + index
        row["note"] = result["note"]
        if row["stage"] != "unclassified":
            continue
        bucket = result["bucket"]
        if bucket != "draft" and (bucket == "review" or n in config.get("include", [])):
            queue(row, "Inspect")
        else:
            queue(row, bucket)


def transition(state, row, stage, answer):
    if stage == "Sweep":
        classify(state, answer)
        queue(row, "done")
        return
    if stage in AGENTS:
        require(answer and not answer["blocker"], (answer or {}).get("blocker") or "No agent answer")
    if stage == "Inspect":
        row["discussion"], row["mobile"] = answer
        queue(row, "Verdict")
    elif stage == "Verdict":
        require(answer["number"] == row["number"] and answer["head"] == row["head"], "Wrong verdict target")
        row["verdict"] = answer
        if answer["productQuestion"] or answer["needsHands"] or answer["dependencies"] or not answer["readyAction"].strip():
            queue(row, "decision", "Product, dependency or evidence gate")
        elif answer["verdict"] in ("DECLINE", "BLOCKED"):
            queue(row, answer["verdict"])
        elif row["number"] in state["config"].get("finish", []) or (
                state["config"].get("finishActionable") and answer["verdict"] in ("MERGE-THEN-FIX", "PUSH-BACK")):
            queue(row, "Prepare")
        elif answer["verdict"] == "MERGE":
            row["commit"] = row["head"]
            queue(row, "CI")
        else:
            queue(row, "decision", "No local fix mandate")
    elif stage == "Prepare":
        if row.get("previous"):
            require(answer == row["previous"], "Different repair parent")
        else:
            row["base"] = answer
        queue(row, "Fix")
    elif stage in ("Fix", "Apply"):
        require(answer["base"] == row.get("previous", row["base"]) and io.SHA.fullmatch(answer["tree"]), "Unbound index")
        row["fixed"] = answer
        queue(row, "Check")
    elif stage == "Check":
        queue(row, "Review")
    elif stage == "Review":
        require(answer["tree"] == row["fixed"]["tree"], "Unconfirmed review tree")
        row["findings"] = answer["findings"]
        if row["findings"]:
            require(not any(h["stage"] == "Apply" for h in row["history"])
                    and sum(h["stage"] == "Review" for h in row["history"]) < 3, "No further reviewed Apply available")
            queue(row, "Apply")
        else:
            row["reviewed"] = answer["tree"]
            queue(row, "Validate")
    elif stage == "Validate":
        require(answer[0] not in (row["head"], row.get("repair")), "Expected a new candidate")
        row["commit"], row["mobile"] = answer
        row.pop("rechecked", None)
        queue(row, "Push")
    elif stage == "Push":
        queue(row, "CI")
    elif stage == "CI":
        if answer == "pending":
            row.setdefault("since", time.time())
            require(time.time() - row["since"] < 7200, "Timed out waiting for exact-head CI")
            queue(row, "CI")
            row["due"] = time.time() + 45
        elif answer == "green":
            outstanding = row.get("fixed", {}).get("needsHands") and row.get("verified") != row["commit"]
            queue(row, "evidence" if outstanding else "Merge")
        elif isinstance(answer, dict) and answer.get("failed"):
            require(answer["commit"] == row["commit"], "Stale failure")
            row["failure"] = answer
            if state["config"].get("repairCI") and not row.get("repair"):
                start_repair(row)
            else:
                queue(row, "red", "CI failed: " + ", ".join(answer["failed"]))
        elif answer == "red":
            row.pop("failure", None)
            queue(row, "red", "No proven failing required job; recheck or defer")
        else:
            queue(row, "blocked", answer)
    elif stage == "Merge":
        row["merged"] = answer
        queue(row, "merged")


def mobile(paths):
    return any("android/" in p.lower() or "gradle" in p.lower() for p in paths)


def local(directory, row, stage):
    n = row["number"]
    if stage == "Inspect":
        files = io.pages(f"pulls/{n}/files")
        require(0 < len(files) < 3000, "Incomplete file list")
        return io.inspect(row, row["head"]), mobile([f["filename"] for f in files])
    if stage == "Prepare":
        require(io.inspect(row, row.get("previous", row["head"])) == row["discussion"], "Discussion changed")
        if row.get("repair"):
            require(io.batch([row])[n] == row["failure"], "Exact-head failure changed")
        if row.get("previous"):
            return io.repair_parent(row)
        return io.prepare(row)
    if stage == "Check":
        return io.staged(row, "check")
    if stage == "Validate":
        return candidate(row, io.staged(row, "commit"))

    def guard():
        control = read(directory / "control.json")
        require(not control["paused"] and n not in control["hold"] and authorized(row, control), "Publication on hold")

    guard()
    intent = write_intent(directory, row)
    if stage == "Push":
        return io.publish(row, guard, intent)
    require(stage == "Merge", "Unknown local action")
    return io.merge(row, guard, intent)


def candidate(row, commit):
    paths = io.run("git", "diff", "--name-only", row["base"], commit, cwd=io.ROOT / f'wt-{row["number"]}')
    return commit, mobile(paths.splitlines())


def write_intent(directory, row):
    suffix = f'-{row["commit"]}' if row.get("repair") else ""
    return directory / f'{row["stage"]}-{row["number"]}{suffix}.intent'


def ready(state, control, now):
    free = CAPACITY.copy()
    candidates = []
    for row in [state["sweep"], *state["rows"].values()]:
        stage = row["stage"]
        if row.get("active"):
            free[lane(stage)] -= 1
        elif stage in AGENTS | LOCAL and not control["paused"] and row["number"] not in control["hold"]:
            if stage == "Inspect" and control["drain"]:
                continue
            if stage in ("Push", "Merge") and not authorized(row, control):
                continue
            if now >= row.get("due", 0):
                candidates.append(row)
    candidates.sort(key=lambda r: (r.get("rank", 0), r["queued"]))
    selected = []
    for row in candidates:
        slot = lane(row["stage"])
        if slot == "CI":
            if free[slot] <= 0 or sum(r["stage"] == "CI" for r in selected) >= 20:
                continue
        elif free[slot] > 0:
            free[slot] -= 1
        else:
            continue
        selected.append(row)
    return selected


def proposal(state, token):
    models = state["config"]["models"]
    roster = [f'{n}:{row["head"]}' for n, row in state["rows"].items()]
    eligible = [n for n, row in state["rows"].items() if row["stage"] not in ("draft", "skip")]
    pages = []
    free = 0
    for role, model, stages in [
        ("build", "mechanical", {"Sweep": 1}),
        ("review-pr", "reviewer", {"Verdict": 3}),
        ("review-changes", "reviewer", {"Review": 3}),
        ("build", "editor", {"Fix": 2, "Apply": 1}),
    ]:
        keys = ["Sweep-0-1"] if model == "mechanical" else [
            f"{stage}-{n}-{i}" for n in eligible
            for stage, count in stages.items() for i in range(1, count + 1)]
        while keys:
            if not free:
                pages.append([])
                free = 200
            chunk, keys = keys[:free], keys[free:]
            pages[-1].append({"agent": role, "model": models[model], "keys": chunk,
                              "lane": "edit" if model == "editor" else "light"})
            free -= len(chunk)
    require(len(pages) <= 8, f"{len(eligible)} eligible PRs need {200 * len(pages) - free} job IDs; "
            "limit 1600 (8 groups of 200, up to 177 eligible PRs). Narrow prs or skip more PRs.")
    groups = [page[0] if len(page) == 1 else {"parts": page} for page in pages]
    name = f"pr-triage-{token}"
    script = state["script"].replace("name: 'pr-triage'", f"name: '{name}'", 1)
    digest = hashlib.sha256("\n".join(roster).encode()).hexdigest()[:16]
    script = script.replace("description: '", f"description: '{len(roster)} PRs, source snapshot {digest}. ", 1)
    return {"script": script, "roundPlan": groups, "args": {"round": token, "roster": roster, **models}}


class Round:
    def __init__(self, directory, state):
        self.directory, self.state = directory, state
        self.jobs = {}
        self.futures = {}

    def checkpoint(self):
        save(self.directory / "state.json", self.state)

    def begin(self, row):
        stage = row["stage"]
        if stage in ("Prepare", "Validate"):
            row.setdefault("preparation", uuid.uuid4().hex)
        attempt = 1 + sum(h["stage"] == stage for h in row["history"])
        job = f'{stage}-{row["number"]}-{attempt}'
        now = time.time()
        row["active"] = job
        row["history"].append({"stage": stage, "attempt": attempt, "start": now, "idle": now - row["queued"]})
        self.jobs[job] = row
        return job

    def reconcile_admission(self):
        name = "pr-triage-" + self.directory.name
        matches = [r["runId"] for r in io.workflow("list")["runs"] if r["name"] == name]
        require(len(matches) == 1, "No unique recorded admission; inspect the run before retrying resume")
        self.state["run"] = matches[0]
        self.checkpoint()

    def admit(self):
        if self.state.get("proposed") and not self.state.get("run"):
            self.reconcile_admission()
        if "run" not in self.state:
            request = proposal(self.state, self.directory.name)
            name = "pr-triage-" + self.directory.name
            check = io.workflow("check", script=request["script"], roundPlan=request["roundPlan"])
            require(check["name"] == name and check.get("round"), "Round support required")
            self.state["proposed"] = True
            self.checkpoint()
            try:
                run = io.workflow("run", **request)["runId"]
            except io.Refused:
                self.state.pop("proposed")
                self.checkpoint()
                raise
            except Exception as exc:
                raise ValueError(f"Admission uncertain; resume {self.directory.name} to reconcile without resubmitting: {exc}") from exc
            self.state["run"] = run
            self.checkpoint()
        while self.advance({}) == "awaiting-approval":
            time.sleep(2)

    def advance(self, update):
        status = io.workflow("advance", runId=self.state["run"], args=update)
        if status["state"] != "running":
            if status["state"] == "awaiting-approval" and not update:
                return status["state"]
            if status["state"] == "completed" and self.state.get("closing"):
                return status["state"]
            if status["state"] == "declined":
                self.state["declined"] = True
                self.checkpoint()
            raise ValueError(f'Round is {status["state"]}; publication stopped')
        if "needs" in update:
            return status["notified"]
        for agent in status["agents"]:
            if agent["state"] == "completed":
                self.end(agent["job"], agent["result"])
            elif agent["state"] in ("failed", "stopped"):
                self.end(agent["job"])
        return status["state"]

    def notify(self, control):
        pending = {}
        for row in self.state["rows"].values():
            if row.get("active") or not (row["stage"] in ("decision", "evidence", "red") or (
                    row["stage"] in ("Push", "Merge") and not authorized(row, control))):
                continue
            event = next((h for h in reversed(row["history"]) if h["stage"] in AGENTS and h.get("run")), None)
            if event and row.get("notified") != row["queued"]:
                pending[f'{event["stage"]}-{row["number"]}-{event["attempt"]}'] = row["queued"]
        batch = self.state.get("noticeBatch", pending)
        if not batch or time.time() < self.state.get("nextNotice", 0):
            return bool(pending)
        sequence = self.state.get("notice", 0) + 1
        self.state["noticeBatch"] = batch
        self.checkpoint()
        if self.advance({"needs": {"sequence": sequence, "jobs": list(batch)}}):
            self.state["notice"] = sequence
            self.state["nextNotice"] = time.time() + 60
            del self.state["noticeBatch"]
            for job, queued in batch.items():
                self.state["rows"][job.split("-")[1]]["notified"] = queued
            self.checkpoint()
            return any(batch.get(job) != queued for job, queued in pending.items())
        else:
            self.state["nextNotice"] = time.time() + 10
            return True

    def close(self):
        if "outcomes" not in self.state:
            control = read(self.directory / "control.json")
            outcomes = []
            for row in self.state["rows"].values():
                stage = row["stage"]
                if stage in ("Push", "Merge") and not authorized(row, control):
                    outcome = stage.lower()
                elif stage in AGENTS | LOCAL or stage == "unclassified":
                    outcome = "unfinished"
                else:
                    outcome = stage.lower()
                outcomes.append([row["number"], outcome])
            self.state["outcomes"] = outcomes
        self.state["closing"] = True
        self.checkpoint()
        self.advance({"close": True, "outcomes": self.state["outcomes"]})

    def end(self, job, answer=None, error=None):
        row = self.jobs.pop(job)
        del row["active"]
        event = row["history"][-1]
        row.pop("due", None)
        event["duration"] = time.time() - event["start"]
        stage = event["stage"]
        if stage == "CI":
            if isinstance(answer, io.TransportError):
                error = str(answer)
            row["transportErrors"] = row.get("transportErrors", 0) + 1 if error else 0
        try:
            if error:
                raise ValueError(error)
            transition(self.state, row, stage, answer)
        except Exception as exc:
            event["error"] = str(exc)
            if stage == "Sweep":
                queue(row, "blocked", str(exc))
                self.checkpoint()
                return
            if stage in ("Push", "Merge") and write_intent(self.directory, row).exists() and event["attempt"] < 3:
                queue(row, stage)
                row["due"] = time.time() + 15
            elif (stage in ("Verdict", "Review") and not answer and event["attempt"] == 1
                  and not error) or (stage == "CI" and error and row["transportErrors"] < 3):
                queue(row, stage)
                if stage == "CI":
                    row["due"] = time.time() + 45
            else:
                queue(row, "blocked", str(exc))
        self.checkpoint()

    def launch(self, executor, rows):
        agents, ci = [], []
        for row in rows:
            if row["stage"] in ("Verdict", "Review") and sum(
                    h["stage"] == row["stage"] for h in row["history"]) >= 3:
                queue(row, "blocked", "Approved review budget exhausted")
                continue
            job = self.begin(row)
            if row["stage"] in AGENTS:
                agents.append(job)
                row["history"][-1]["run"] = self.state["run"]
                if row["stage"] == "Sweep":
                    assignment = list(self.state["rows"].values())
                else:
                    brief = self.state["config"].get("briefs", {}).get(str(row["number"]), "")
                    assignment = {"pr": row, "brief": brief}
                save(self.directory / f"{job}.json", assignment)
            elif row["stage"] == "CI":
                ci.append(job)
        self.checkpoint()
        for row in rows:
            if row["stage"] in LOCAL - {"CI"}:
                future = executor.submit(local, self.directory, row, row["stage"])
                self.futures[future] = [row["active"]]
        if ci:
            self.futures[executor.submit(io.batch, [self.jobs[job] for job in ci])] = ci
        if agents:
            self.advance({"release": agents})

    def collect(self):
        for future in list(self.futures):
            if not future.done():
                continue
            for job in self.futures.pop(future):
                row = self.jobs[job]
                try:
                    result = future.result()
                    answer = result[row["number"]] if row["stage"] == "CI" else result
                except (io.TransportError, OSError, subprocess.TimeoutExpired) as exc:
                    self.end(job, error=str(exc))
                except Exception as exc:
                    if row["stage"] == "CI":
                        self.end(job, answer=f"Unverified: {exc}")
                    else:
                        self.end(job, error=str(exc))
                else:
                    self.end(job, answer)
        self.advance({"read": [job for job, row in self.jobs.items() if row["stage"] in AGENTS]})

    def recover(self):
        for row in [self.state["sweep"], *self.state["rows"].values()]:
            if not row.get("active"):
                continue
            job = row["active"]
            self.jobs[job] = row
            event = row["history"][-1]
            if row["stage"] in AGENTS:
                require(event["run"] == self.state["run"], "Wrong round")
                self.advance({"release": [job]})
            elif row["stage"] in {"Prepare", "Validate"}:
                try:
                    recovered = io.reconcile(row)
                    if recovered and row["stage"] == "Validate":
                        recovered = candidate(row, recovered)
                except Exception as exc:
                    self.end(job, error=f"Interrupted; work preserved: {exc}")
                else:
                    if recovered:
                        self.end(job, recovered)
                    else:
                        del self.jobs[job]
                        del row["active"]
                        event.update(error="Interrupted before mutation", duration=time.time() - event["start"])
                        queue(row, row["stage"])
            else:
                del self.jobs[job]
                del row["active"]
                event.update(error="Interrupted", duration=time.time() - event["start"])
                queue(row, row["stage"])

    def drive(self):
        if self.state.get("closing"):
            self.close()
            return
        self.admit()
        self.recover()
        with ThreadPoolExecutor(max_workers=sum(CAPACITY.values()) + 1) as executor:
            if not (self.directory / "workers.json").exists():
                executor.submit(lambda: save(self.directory / "workers.json", round_workers.snapshot()))
            while True:
                self.collect()
                control = read(self.directory / "control.json")
                decide(self.state, control.get("resolve", {}))
                notices = self.notify(control)
                rows = ready(self.state, control, time.time())
                if rows:
                    self.launch(executor, rows)
                elif not self.jobs:
                    if not ready(self.state, control, float("inf")):
                        if ready(self.state, {**control, "paused": False, "drain": False, "hold": []}, float("inf")):
                            time.sleep(2)
                            continue
                        if notices:
                            time.sleep(2)
                            continue
                        if any(r["stage"] in {"decision", "evidence", "red", "Merge", "Push"}
                               for r in self.state["rows"].values()):
                            self.state["waitingForLead"] = True
                            self.checkpoint()
                            if read(self.directory / "control.json") != control:
                                self.state.pop("waitingForLead")
                                self.checkpoint()
                                continue
                            return
                        break
                if self.futures:
                    wait(self.futures, timeout=2, return_when=FIRST_COMPLETED)
                else:
                    time.sleep(2)
        self.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["start", "resume", "control", "status", "close"])
    parser.add_argument("target")
    parser.add_argument("value", nargs="?")
    args = parser.parse_args()
    if args.action != "status":
        io.require_session()
    os.umask(0o077)
    HOME.mkdir(parents=True, exist_ok=True)
    if args.action == "start":
        directory = HOME / uuid.uuid4().hex
    else:
        require(re.fullmatch("[a-f0-9]{32}", args.target), "Invalid round")
        directory = HOME / args.target
    active = HOME / "active"
    if args.action in ("control", "status"):
        state = read(directory / "state.json")
        if args.action == "status":
            print(json.dumps({n: [r["stage"], r["reason"] if "reason" in r else "", r.get("active")]
                              for n, r in state["rows"].items()}))
            return
        require(active.read_text() == directory.name, "Inactive round")
        if args.action == "control":
            update = read(Path(args.value))
            require(state["session"] == os.environ["OPENCODE_SESSION_ID"], "Use the owning session")
            require(set(update) <= {"paused", "drain", "hold", "authority", "resolve"}, "Unknown control")
            control = {**read(directory / "control.json"), **update}
            require(type(control["paused"]) is bool and type(control["drain"]) is bool
                    and isinstance(control["hold"], list) and all(type(n) is int for n in control["hold"]), "Invalid control")
            validate_grants(control["authority"], state["rows"])
            decide(state, control.get("resolve", {}))
            save(directory / "control.json", control)
            if not state.get("waitingForLead"):
                return
    with (HOME / "lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if args.action == "start":
            require(not active.exists(), f"Resume the active round in {HOME}")
            config = read(Path(args.target))
            if "prs" in config and not config["prs"]:
                parser.error("Empty prs: omit prs to select all open PRs")
            script = WORKFLOW.read_text()
            rows = freeze(config, io.snapshot())
            grants = config.pop("authority", {})
            validate_grants(grants, rows)
            state = {"config": config, "script": script, "session": os.environ["OPENCODE_SESSION_ID"],
                     "rows": rows, "sweep": {"number": 0, "history": []}}
            queue(state["sweep"], "Sweep")
            directory.mkdir()
            save(directory / "control.json", {"authority": grants, "paused": False, "drain": False, "hold": []})
            save(directory / "state.json", state)
            active.write_text(directory.name)
        else:
            require(active.read_text() == directory.name, "Inactive round")
            state = read(directory / "state.json")
            require(state["session"] == os.environ["OPENCODE_SESSION_ID"], "Resume in the owning session")
            if args.action == "close":
                if state.get("proposed") and not state.get("run"):
                    Round(directory, state).reconcile_admission()
                if state.get("run"):
                    status = io.workflow("status", runId=state["run"])
                    if status["state"] in ("declined", "failed", "stopped", "completed"):
                        active.unlink()
                        return
                require(not any(row.get("active") for row in [state["sweep"], *state["rows"].values()]),
                        "Resume and drain active work first")
                if state.get("run"):
                    Round(directory, state).close()
                active.unlink()
                return
        print(directory, flush=True)
        if state.pop("waitingForLead", None):
            save(directory / "state.json", state)
        try:
            Round(directory, state).drive()
        except Exception:
            if state.get("declined") or not (state.get("proposed") or state.get("run")):
                active.unlink()
            raise
        if state.get("closing"):
            active.unlink()
        else:
            print("Waiting for lead: supply control or close the round.")
        print(json.dumps({n: r["stage"] for n, r in state["rows"].items()}))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError) as error:
        raise SystemExit(str(error)) from error
