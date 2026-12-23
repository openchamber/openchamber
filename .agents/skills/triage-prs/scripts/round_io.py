"""Boundaries for the triage coordinator: Workflows, GitHub and the reviewed index."""

import hashlib
from functools import lru_cache
import json
import os
from pathlib import Path
import re
import subprocess
import urllib.request


ROOT = Path("/tmp/triage")
HERE = Path(__file__).resolve().parent
REPO = "openchamber/openchamber"
SHA = re.compile("[0-9a-f]{40}")


class TransportError(RuntimeError):
    pass


def require(ok, message):
    if not ok:
        raise ValueError(message)


def run(*cmd, data=None, cwd=None, env=None):
    result = subprocess.run(cmd, input=data or "", cwd=cwd, capture_output=True, text=True, timeout=120,
                            env={**os.environ, "GH_PROMPT_DISABLED": "1", "GIT_TERMINAL_PROMPT": "0",
                                 "GIT_NO_REPLACE_OBJECTS": "1", **(env or {})})
    if result.returncode and cmd[:2] == ("gh", "api"):
        raise TransportError(result.stderr.strip() or "GitHub API unavailable")
    require(result.returncode == 0, result.stderr.strip() or result.stdout.strip() or f"{cmd[0]} failed")
    return result.stdout.strip()


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def require_session():
    if not all(os.environ.get(key, "").strip() for key in (
            "OPENCODE_SESSION_ID", "OPENCHAMBER_AGENT_TOOL_URL", "OPENCHAMBER_AGENT_TOOL_TOKEN")):
        raise SystemExit("Run in the owning managed OpenChamber session with Workflows enabled. "
                         "The shell needs OPENCODE_SESSION_ID, OPENCHAMBER_AGENT_TOOL_URL and OPENCHAMBER_AGENT_TOOL_TOKEN.")


class Refused(ValueError):
    """A definitive rejection before a workflow write."""


def workflow(action, **fields):
    require_session()
    # The same managed tool and calling session as an interactive proposal.
    payload = {"tool": "openchamber_workflow", "sessionID": os.environ["OPENCODE_SESSION_ID"],
               "input": {"action": f"workflow.{action}", **fields}}
    request = urllib.request.Request(os.environ["OPENCHAMBER_AGENT_TOOL_URL"], json.dumps(payload).encode(),
                                     {"Authorization": "Bearer " + os.environ["OPENCHAMBER_AGENT_TOOL_TOKEN"],
                                      "Content-Type": "application/json"})
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect()).open(request, timeout=30) as response:
            answer = json.load(response)
    except urllib.error.HTTPError as exc:
        if exc.code in (400, 401, 403, 404, 413):
            raise Refused(f"Managed callback rejected workflow.{action}: HTTP {exc.code}") from exc
        raise
    if answer.get("ok") is False and answer.get("error", {}).get("kind") == "usage":
        raise Refused(answer["error"]["message"])
    require(answer.get("ok") is True, answer.get("error", {}).get("message", "Workflow action refused"))
    return answer["data"]


def api(endpoint):
    return json.loads(run("gh", "api", f"repos/{REPO}/{endpoint}"))


def pages(endpoint):
    chunks = json.loads(run("gh", "api", "--paginate", "--slurp", f"repos/{REPO}/{endpoint}?per_page=100"))
    return [item for chunk in chunks for item in chunk]


def snapshot():
    rows = pages("pulls")
    return [{"number": p["number"], "head": p["head"]["sha"], "draft": p["draft"],
             "author": p["user"]["login"], "title": p["title"], "branch": p["head"]["ref"],
             "repo": (p["head"]["repo"] or {}).get("full_name")} for p in rows]


def check_source(row, live, expected):
    require(live["number"] == row["number"] and live["state"] == "open" and live["draft"] is False
            and live["head"]["sha"] == expected and live["head"]["ref"] == row["branch"]
            and live["head"]["repo"]["full_name"] == row["repo"] and live["user"]["login"] == row["author"]
            and live["base"]["ref"] == "main" and live["base"]["repo"]["full_name"] == REPO,
            "PR moved, closed, converted to draft or changed source")


def inspect(row, expected, *, merging=False):
    n = row["number"]
    discussion = []
    for endpoint in (f"issues/{n}/comments", f"pulls/{n}/reviews", f"pulls/{n}/comments"):
        events = []
        for p in pages(endpoint):
            # A passing bot review is posted again on every new head. Its presence
            # is expected; a finding, an unknown bot or human feedback still blocks.
            if (endpoint == f"issues/{n}/comments" and p["user"]["login"] == "openchamber-bot[bot]"
                    and re.search(r'<!-- oc-review-meta \{"head":"[a-f0-9]{40}","verdict":"pass"\} -->',
                                  p.get("body") or "")):
                continue
            events.append((p["id"], p.get("state"), p.get("updated_at"), p.get("body")))
        discussion.append(events)
    live = api(f"pulls/{n}")
    check_source(row, live, expected)
    require(live["changed_files"] > 0 and live["additions"] + live["deletions"] > 0, "No proven PR delta")
    labels = {item["name"] for item in live["labels"]}
    require(not labels.intersection({"links-in-house-issue", "evidence-in-branch", "needs-visual-evidence"}),
            "Missing evidence or in-house issue")
    if merging:
        require(live["mergeable"] is True and live["mergeable_state"] == "clean", "Merge is not clean")
    value = [live["title"], live["body"], discussion]
    return hashlib.sha256(json.dumps(value).encode()).hexdigest()


def require_write_access():
    query = f'query {{repository(owner:"{REPO.split("/")[0]}",name:"{REPO.split("/")[1]}"){{viewerPermission}}}}'
    result = json.loads(run("gh", "api", "graphql", "-f", f"query={query}"))
    permission = ((result.get("data") or {}).get("repository") or {}).get("viewerPermission")
    require(not result.get("errors") and permission in ("WRITE", "MAINTAIN", "ADMIN"),
            f"No write permission on {REPO}")


def prepare(row):
    n = str(row["number"])
    if row["repo"] == REPO:
        require_write_access()
    author = api(f'commits/{row["head"]}').get("author") or {}
    require(author.get("login") == row["author"], "Source tip does not prove the contributor's identity")
    wt, state = ROOT / f"wt-{n}", ROOT / f"st-{n}"
    require(not wt.exists() and not state.exists(), "Existing triage work preserved")
    for suffix in ("", "-head"):
        require(not run("git", "for-each-ref", "--format=%(refname)", f"refs/heads/pr{n}{suffix}"),
                "Existing local branch preserved")
    output = run("bash", HERE / "prep.sh", n, env={"TRIAGE_SKIP_INSTALL": "1", "TRIAGE_DISCARD": "0",
                                                  "TRIAGE_PREPARATION": row["preparation"],
                                                  "TRIAGE_WT": str(wt), "TRIAGE_STATE": str(state)})
    require("CLEAN" in output.splitlines() or "CONFLICTS" in output.splitlines(), "Prep failed")
    return prepared(row)


def prepared(row):
    n = row["number"]
    wt, state = ROOT / f"wt-{n}", ROOT / f"st-{n}"
    source, branch, allowed, lease = (state / "cur.txt").read_text().split()
    # prep.sh writes a bare owner for <owner>/openchamber and any other repository in full.
    repository = source if "/" in source else f"{source}/openchamber"
    require(lease == row["head"] and branch == row["branch"] and repository == row["repo"]
            # The flag describes forks only; prepare() and push-pending.py check our permission here.
            and (allowed == "true" or repository == REPO), "Prepared source differs or cannot be modified")
    token, base, index, files = (state / "prepared.txt").read_text().split()
    require(token == row["preparation"] and SHA.fullmatch(base)
            and run("git", "symbolic-ref", "HEAD", cwd=wt) == f"refs/heads/pr{n}"
            and run("git", "rev-parse", "--verify", f"refs/heads/pr{n}-head", cwd=wt) == lease
            and ((state / "pushed.txt").read_text().strip() == row["previous"] if row.get("previous")
                 else not (state / "pushed.txt").exists()), "Different preparation; work preserved")
    if row["stage"] == "Prepare" and not row.get("previous"):
        require(run("git", "rev-parse", "HEAD", cwd=wt) == base
                and run("bash", HERE / "prep.sh", "--fingerprint", cwd=wt) == f"{index} {files}"
                and run("git", "diff", "--cached", "--name-only", base, cwd=wt), "Prepared index changed or empty")
    return base


def repair_parent(row):
    previous = row["previous"]
    require(prepared(row) == row["base"] and previous == row["repair"] == row["commit"], "Wrong repair base")
    original = {**row, "reviewed": row["priorReview"]}
    del original["previous"]
    pending(original, "--confirm-only")
    return previous


def reconcile(row):
    n = row["number"]
    wt, state = ROOT / f"wt-{n}", ROOT / f"st-{n}"
    if row["stage"] == "Prepare" and row.get("repair"):
        return None if row.get("previous") or (not wt.exists() and not state.exists()) else prepared(row)
    if row["stage"] == "Prepare" and not wt.exists() and not state.exists():
        return None
    base = prepared(row)
    if row["stage"] == "Prepare":
        return base
    require(row["stage"] == "Validate" and base == row["base"] and row["fixed"]["tree"] == row["reviewed"],
            "Different review or base")
    commit = run("git", "rev-parse", "HEAD", cwd=wt)
    receipts = [p for p in state.glob("pending-ci-*.json") if p.name != f'pending-ci-{row.get("previous")}.json']
    parent = row.get("previous", base)
    if commit == parent and not receipts:
        staged(row, "check")
        return None
    require(SHA.fullmatch(commit) and receipts == [state / f"pending-ci-{commit}.json"],
            "Missing or ambiguous receipt; do not repeat commit")
    verify_receipt(row, commit)
    require(run("git", "rev-list", "--parents", "-1", commit, cwd=wt) == f"{commit} {parent}"
            and run("git", "rev-parse", "HEAD^{tree}", cwd=wt) == row["reviewed"]
            and run("git", "log", "-1", "--format=%an <%ae>", commit, cwd=wt)
            == run("git", "log", "-1", "--format=%an <%ae>", row["head"], cwd=wt)
            and not run("git", "status", "--porcelain", cwd=wt), "Changed landing commit or worktree")
    return commit


def staged(row, action):
    n, fixed = row["number"], row["fixed"]
    wt, state = ROOT / f"wt-{n}", ROOT / f"st-{n}"
    parent = row.get("previous", row["base"])
    require(fixed["base"] == parent and SHA.fullmatch(fixed["tree"]), "Changed base or invalid index")
    command = ["bash", HERE / "staged-finish.sh", action, wt, state, "fresh", parent, fixed["tree"]]
    if action == "check":
        return run(*command)
    require(action == "commit" and row["reviewed"] == fixed["tree"], "No independent final review")
    metadata = json.dumps({**fixed, "reviewed": True})
    if row.get("previous"):
        repair_parent_source = prepared(row)
        require(repair_parent_source == row["base"] and fixed["tree"] != row["priorReview"], "Empty repair")
        command[2] = "revision"
        output = run(*command, str(n), row["base"], data=metadata)
    else:
        output = run(*command, str(n), data=metadata)
    lines = output.splitlines()
    require(len(lines) >= 3 and lines[-3] == "PENDING_CI", "Missing receipt")
    match = re.fullmatch("commit=([a-f0-9]{40})", lines[-2])
    require(match, "Missing commit")
    commit = match[1]
    require(lines[-1] == f"receipt={state}/pending-ci-{commit}.json", "Wrong receipt path")
    verify_receipt(row, commit)
    return commit


def verify_receipt(row, commit):
    n = row["number"]
    receipt = json.loads((ROOT / f"st-{n}/pending-ci-{commit}.json").read_text())
    require(receipt["status"] == "PENDING_CI" and receipt["number"] == n
            and receipt["commit"] == commit and receipt["base"] == row["base"]
            and receipt["tree"] == row["reviewed"] and receipt["reviewed"] is True
            and receipt["source"] == {"repository": row["repo"], "ref": "refs/heads/" + row["branch"],
                                      "lease": row["head"]}, "Unbound receipt")
    if row.get("previous"):
        require(receipt.get("previousLease") == row["previous"]
                and receipt.get("worktree") == str((ROOT / f"wt-{n}").resolve()), "Wrong revision lease")
    else:
        require("previousLease" not in receipt and "worktree" not in receipt, "Unexpected repeat receipt")


def pending(row, *flags):
    verify_receipt(row, row["commit"])
    return run("python3", HERE / "push-pending.py", *flags, f'{row["number"]}:{row["commit"]}')


def publish(row, guard, intent):
    n, commit = row["number"], row["commit"]
    if intent.exists():
        require(intent.read_text() == commit, "Different push in flight")
    else:
        run("git", "fetch", "-q", "origin", "main", cwd=ROOT / f"wt-{n}")
        pending(row)
        require(inspect(row, row.get("previous", row["head"])) == row["discussion"], "Thread changed before push")
        guard()
        with intent.open("x") as stream:
            stream.write(commit)
        failure = None
        try:
            pending(row, "--push")
        except (ValueError, subprocess.SubprocessError, OSError) as error:
            # An interrupted call may have reached the fork. Only confirmation is safe.
            failure = error
        if failure:
            try:
                pending(row, "--confirm-only")
            except (ValueError, subprocess.SubprocessError, OSError) as confirmation:
                raise ValueError(f"Push refused or interrupted: {failure}. Confirmation: {confirmation}") from failure
            return
    pending(row, "--confirm-only")


CHECKS = {"type-check", "lint", "changed-gate", "tests", "build"}


@lru_cache(maxsize=2)
def workflow_id(file):
    return api(f"actions/workflows/{file}")["id"]


def checks(row, pr, *, details=False):
    require(pr["number"] == row["number"] and pr["isDraft"] is False and pr["state"] == "OPEN"
            and pr["headRefOid"] == row["commit"] and pr["baseRefName"] == "main", "CI head changed")
    commit = pr["commits"]["nodes"][0]["commit"]
    require(commit["oid"] == row["commit"], "CI belongs to another commit")
    rollup = commit["statusCheckRollup"]
    if not rollup:
        return "pending"
    contexts = rollup["contexts"]
    require(not contexts["pageInfo"]["hasNextPage"], "Partial CI evidence")
    required = set(CHECKS)
    mobile = row["mobile"]
    if mobile:
        required.update(("Android debug APK", "iOS simulator app"))
    passed = set()
    pending_check = False
    failed = set()
    red = rollup["state"] in ("ERROR", "FAILURE")
    android = None
    for check in contexts["nodes"]:
        if check["__typename"] != "CheckRun":
            continue
        suite = check["checkSuite"]
        workflow_run = suite.get("workflowRun") or {}
        identity = (workflow_run.get("workflow") or {}).get("databaseId")
        name = check["name"]
        if name not in required or identity != workflow_id("oc-review.yml" if name in CHECKS else "mobile-ci.yml"):
            continue
        require(suite["app"]["slug"] == "github-actions" and suite["commit"]["oid"] == row["commit"],
                "Untrusted check or SHA")
        if check["status"] != "COMPLETED":
            pending_check = True
            continue
        if check["conclusion"] != "SUCCESS":
            red = True
            if check["conclusion"] == "FAILURE":
                failed.add(name)
            continue
        if name == "Android debug APK":
            android = workflow_run["databaseId"]
        passed.add(name)
    if red:
        if details and failed:
            return {"failed": sorted(failed), "commit": row["commit"]}
        return "red"
    if android is not None:
        artifacts = api(f"actions/runs/{android}/artifacts?per_page=100")
        require(any(a["name"] == "openchamber-android-debug-apk" and not a["expired"]
                    and a["workflow_run"]["head_sha"] == row["commit"] for a in artifacts["artifacts"]),
                "No live Android artifact")
    return "green" if not pending_check and passed == required and rollup["state"] == "SUCCESS" else "pending"


def batch(rows):
    fields = """number state isDraft headRefOid baseRefName commits(last:1) { nodes { commit { oid
      statusCheckRollup { state contexts(first:100) { pageInfo { hasNextPage } nodes { __typename
        ... on CheckRun { name status conclusion checkSuite { app { slug } commit { oid }
          workflowRun { databaseId workflow { databaseId } } } } } } } } } }"""
    parts = [f'p{r["number"]}:pullRequest(number:{r["number"]}){{{fields}}}' for r in rows]
    query = 'query {repository(owner:"openchamber",name:"openchamber"){' + " ".join(parts) + "}}"
    result = json.loads(run("gh", "api", "graphql", "-f", f"query={query}"))
    require(not result.get("errors"), "Incomplete CI response")
    evidence = result["data"]["repository"]
    outcomes = {}
    for row in rows:
        n = row["number"]
        try:
            outcomes[n] = checks(row, evidence[f"p{n}"], details=True)
        except (TransportError, OSError, subprocess.TimeoutExpired) as error:
            outcomes[n] = TransportError(str(error))
        except (ValueError, KeyError, TypeError, IndexError, subprocess.SubprocessError) as error:
            outcomes[n] = f"Unverified: {error}"
    return outcomes


def merge(row, guard, intent):
    n, commit = row["number"], row["commit"]
    if not intent.exists():
        require(batch([row])[n] == "green", "CI changed before merge")
        require(inspect(row, commit, merging=True) == row["discussion"], "Thread changed before merge")
        guard()
        with intent.open("x") as stream:
            stream.write(commit)
        try:
            run("gh", "pr", "merge", str(n), "-R", REPO, "--squash", "--match-head-commit", commit)
        except (ValueError, subprocess.SubprocessError, OSError):
            pass
    live = api(f"pulls/{n}")
    require(intent.read_text() == commit and live["merged"] and live["head"]["sha"] == commit
            and SHA.fullmatch(live["merge_commit_sha"]), "Merge unconfirmed; do not repeat")
    return live["merge_commit_sha"]
