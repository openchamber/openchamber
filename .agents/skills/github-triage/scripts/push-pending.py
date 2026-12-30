#!/usr/bin/env python3
"""Check explicitly listed PENDING_CI receipts, or push their commits serially."""

import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import sys


ROOT = Path("/tmp/triage")
REPO = "openchamber/openchamber"
SHA = re.compile(r"[0-9a-f]{40}")
OWNER = re.compile(r"[A-Za-z0-9][A-Za-z0-9-]{0,38}")
NAME = re.compile(r"(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def run(*args, cwd=None):
    result = subprocess.run(
        args, cwd=cwd, text=True, capture_output=True, stdin=subprocess.DEVNULL,
        env={**os.environ, "GH_PROMPT_DISABLED": "1", "GIT_TERMINAL_PROMPT": "0"},
        timeout=90, check=False,
    )
    if result.returncode:
        raise ValueError(result.stderr.strip() or result.stdout.strip() or f"{args[0]} failed")
    return result.stdout.rstrip("\n")


def github(number):
    query = """query($number: Int!) {
      repository(owner: "openchamber", name: "openchamber") {
        ref(qualifiedName: "refs/heads/main") { target { __typename oid } }
        pullRequest(number: $number) {
          number state isDraft maintainerCanModify headRefName headRefOid
          baseRef { name repository { nameWithOwner } }
          headRepository { id nameWithOwner isArchived viewerPermission owner { __typename } }
        }
      }
    }"""
    result = json.loads(run("gh", "api", "graphql", "-f", f"query={query}", "-F", f"number={number}"))
    require(not result.get("errors"), "GitHub could not prove the PR and main")
    return (result.get("data") or {}).get("repository") or {}


def read_receipt(path, number, commit):
    return validate_receipt(json.loads(path.read_text()), number, commit)


def validate_receipt(receipt, number, commit):
    require(isinstance(receipt, dict), "Receipt is not an object")
    require(
        receipt.get("status") == "PENDING_CI" and receipt.get("reviewed") is True
        and type(receipt.get("number")) is int and receipt["number"] == number
        and receipt.get("commit") == commit,
        "Receipt is not an independently reviewed PENDING_CI for this PR and SHA",
    )
    for key in ("base", "tree"):
        require(isinstance(receipt.get(key), str) and SHA.fullmatch(receipt[key]), f"Invalid receipt {key}")
    require(receipt["base"] != commit, "Receipt points to the base commit")
    source = receipt.get("source")
    require(isinstance(source, dict) and all(isinstance(source.get(key), str) and source[key]
                                             for key in ("repository", "ref", "lease")),
            "Receipt has no complete prepared PR source; prepare it again")
    for key in ("subject", "author", "authorComment", "notes"):
        require(isinstance(receipt.get(key), str), f"Invalid receipt {key}")
    require(receipt["subject"] and receipt["author"], "Receipt subject or author is empty")
    require(isinstance(receipt.get("closes"), list), "Invalid receipt closes")
    require(isinstance(receipt.get("declined"), list), "Invalid receipt declined")
    if "previousLease" in receipt or "worktree" in receipt:
        require(isinstance(receipt.get("previousLease"), str) and SHA.fullmatch(receipt["previousLease"])
                and isinstance(receipt.get("worktree"), str) and Path(receipt["worktree"]).is_absolute(),
                "Incomplete repeat-preparation receipt")
    return receipt


def check_local(git, number, receipt, lease):
    commit, base, tree = (receipt[key] for key in ("commit", "base", "tree"))
    require(git("status", "--porcelain=v1", "--untracked-files=all", "--ignore-submodules=none") == "",
            "PR worktree is dirty")
    require(git("rev-parse", "HEAD") == commit, "Local HEAD differs from the explicit SHA")
    chain = git("rev-list", "--parents", "--reverse", f"{base}..{commit}").splitlines()
    if "previousLease" not in receipt:
        require(len(chain) == 1, "Commit is not a single child of the receipt base")
    parent = base
    for entry in chain:
        child, *parents = entry.split()
        require(parents == [parent], "Reviewed commits do not form a linear chain on the receipt base")
        require(git("log", "-1", "--format=%an <%ae>", child) == receipt["author"],
                "A reviewed commit has a different author")
        parent = child
    require(parent == commit, "Receipt has no reviewed commits above its base")
    require(git("rev-parse", f"{commit}^{{tree}}") == tree, "Commit tree differs from receipt")
    require(git("rev-parse", f"{base}^{{tree}}") != tree, "Commit has an empty delta")
    require(git("log", "-1", "--format=%s", commit) == receipt["subject"], "Subject differs from receipt")
    author_ref = f"refs/heads/pr{number}-head"
    require(git("rev-parse", "--verify", author_ref) == lease, "Local author ref differs from cur.txt lease")
    require(git("log", "-1", "--format=%an <%ae>", commit) == receipt["author"]
            == git("log", "-1", "--format=%an <%ae>", author_ref), "Author differs from receipt or author ref")


def resolves_to(recorded, repository_id):
    """Whether GitHub resolves a recorded name, following renames, to this exact repository."""
    owner, name = recorded.split("/")
    query = """query($owner: String!, $name: String!) {
      repository(owner: $owner, name: $name, followRenames: true) { id }
    }"""
    result = json.loads(run("gh", "api", "graphql", "-f", f"query={query}", "-f", f"owner={owner}", "-f", f"name={name}"))
    found = ((result.get("data") or {}).get("repository") or {}).get("id")
    return not result.get("errors") and bool(found) and found == repository_id


def same_head_repository(recorded, named, remote):
    live = remote.get("nameWithOwner") or ""
    if live.casefold() == recorded.casefold():
        return True
    # cur.txt with a bare owner never proved the repository name: older preparations assumed
    # "openchamber" and fetched through GitHub's rename redirect. Accept the live name only
    # for the same owner and the very repository the assumed name leads to.
    return (not named and live.split("/")[0].casefold() == recorded.split("/")[0].casefold()
            and resolves_to(recorded, remote.get("id")))


def checked_pr(number, recorded, named, branch, repository):
    pr = repository.get("pullRequest") or {}
    remote = pr.get("headRepository") or {}
    base = pr.get("baseRef") or {}
    require(pr.get("number") == number and pr.get("state") == "OPEN", "PR is no longer open")
    require(pr.get("isDraft") is False, "PR is a draft or draft state is unknown")
    require(pr.get("headRefName") == branch
            and same_head_repository(recorded, named, remote),
            "Current GitHub head branch or repository differs from cur.txt")
    require(base.get("name") == "main" and (base.get("repository") or {}).get("nameWithOwner") == REPO,
            "PR no longer targets openchamber/openchamber main")
    return pr, remote


def check_main(git, receipt, repository):
    obj = (repository.get("ref") or {}).get("target") or {}
    main = obj.get("oid")
    require(obj.get("__typename") == "Commit"
            and isinstance(main, str) and SHA.fullmatch(main), "Could not prove current GitHub main")
    require(git("rev-parse", "--is-shallow-repository") == "false", "Cannot prove ancestry from shallow history")
    require(git("cat-file", "-t", main) == "commit", "Current GitHub main is unavailable locally")
    require(git("merge-base", receipt["base"], main) == receipt["base"], "Pinned base is not on current GitHub main")
    require(git("merge-base", receipt["commit"], main) != receipt["commit"],
            "Candidate is already on current GitHub main")
    require(git("rev-parse", f"{main}^{{tree}}") != receipt["tree"], "Candidate has the same tree as current main")


def check_push_url(git, url):
    config = git("config", "--null", "--list")
    for entry in config.split("\0"):
        name, _, prefix = entry.partition("\n")
        if (name.startswith("url.") and name.endswith((".insteadof", ".pushinsteadof"))
                and prefix and url.startswith(prefix)):
            raise ValueError("Git URL rewrite would change the push destination")


def write_pushed(state, commit):
    tmp = tempfile.NamedTemporaryFile(mode="w", dir=state, prefix=".pushed-", delete=False)
    path = Path(tmp.name)
    try:
        with tmp:
            tmp.write(commit + "\n")
        path.replace(state / "pushed.txt")
    finally:
        if path.exists():
            path.unlink()


def reissue(number, commit, tree, base, previous, worktree, metadata):
    state = ROOT / f"st-{number}"
    worktree = worktree.resolve()
    git = worktree_git(worktree)
    recorded, named, branch, may_modify, lease, ref = prepared_source(state, git)
    require(previous != commit and (state / "pushed.txt").read_text().strip() == previous,
            "Explicit previous lease does not match the last confirmed push")
    author = git("log", "-1", "--format=%an <%ae>", lease)
    require(git("log", "-1", "--format=%an <%ae>", previous) == author,
            "The previous push has a different author")
    require(isinstance(metadata, dict) and metadata.get("reviewed") is True,
            "Independent review metadata is required")
    receipt = validate_receipt({
        **{key: metadata.get(key) for key in ("reviewed", "authorComment", "closes", "notes", "declined")},
        "status": "PENDING_CI", "number": number, "commit": commit, "tree": tree, "base": base,
        "subject": git("log", "-1", "--format=%s", commit), "author": author,
        "source": {"repository": recorded, "ref": ref, "lease": lease},
        "previousLease": previous, "worktree": str(worktree),
    }, number, commit)
    check_local(git, number, receipt, lease)
    live = check_live(git, receipt, number, recorded, named, branch, may_modify, previous)
    url = f"https://github.com/{live}.git"
    check_push_url(git, url)
    check_remote_ref(git, url, ref, previous)
    destination = state / f"pending-ci-{commit}.json"
    tmp = tempfile.NamedTemporaryFile(mode="w", dir=state, prefix=".pending-ci-", delete=False)
    path = Path(tmp.name)
    try:
        with tmp:
            json.dump(receipt, tmp)
            tmp.write("\n")
        os.link(path, destination)
    finally:
        path.unlink()
    return f"PENDING_CI\ncommit={commit}\nreceipt={destination}"


def worktree_git(worktree):
    def git(*args):
        return run("git", "--no-replace-objects", "-c", "core.hooksPath=/dev/null", *args, cwd=worktree)

    require(Path(git("rev-parse", "--show-toplevel")).resolve() == worktree.resolve(),
             "Expected the registered PR worktree root")
    return git


def prepared_source(state, git):
    source, branch, may_modify, lease = (state / "cur.txt").read_text().split()
    owner, named, name = source.partition("/")
    require(OWNER.fullmatch(owner) and (not named or NAME.fullmatch(name)) and SHA.fullmatch(lease),
            "Invalid head repository or lease in cur.txt")
    require(branch.casefold() != "main", "Refusing any branch named main")
    ref = f"refs/heads/{branch}"
    git("check-ref-format", ref)
    return source if named else f"{owner}/openchamber", bool(named), branch, may_modify, lease, ref


def check_live(git, receipt, number, recorded, named, branch, may_modify, expected, *, confirm_only=False):
    repository = github(number)
    pr, remote = checked_pr(number, recorded, named, branch, repository)
    check_main(git, receipt, repository)
    require(pr.get("headRefOid") == expected, "GitHub PR HEAD changed from the expected SHA")
    live = remote["nameWithOwner"]
    if confirm_only:
        return live
    require(remote.get("isArchived") is False, "The head repository is read-only")
    can_write = remote.get("viewerPermission") in ("WRITE", "MAINTAIN", "ADMIN")
    if live == REPO:
        # maintainerCanModify describes forks only; GitHub always reports false here.
        require(can_write, "No write permission on openchamber/openchamber")
        return live
    require(may_modify == "true" and pr.get("maintainerCanModify") is True,
            "Maintainer edits are not allowed")
    require(can_write or (remote.get("owner") or {}).get("__typename") == "User",
            "No direct push permission on the head repository")
    return live


def check_remote_ref(git, url, ref, expected):
    require(git("ls-remote", "--exit-code", "--refs", url, ref) == f"{expected}\t{ref}",
            "Remote branch does not match the expected SHA")


def process(number, commit, push, *, confirm_only=False):
    state = ROOT / f"st-{number}"
    receipt = read_receipt(state / f"pending-ci-{commit}.json", number, commit)
    git = worktree_git(Path(receipt.get("worktree", ROOT / f"wt-{number}")))
    recorded, named, branch, may_modify, lease, ref = prepared_source(state, git)
    require(receipt["source"] == {"repository": recorded, "ref": ref, "lease": lease},
            "Receipt source differs from the prepared fork, branch or lease")
    check_local(git, number, receipt, lease)

    marker = state / "pushed.txt"
    recorded_push = marker.read_text().strip() if marker.exists() else None
    previous = receipt.get("previousLease")
    require(recorded_push in (previous, commit), "Recorded previous push differs from the receipt lease")
    expected = commit if confirm_only or recorded_push == commit else previous or lease
    live = check_live(git, receipt, number, recorded, named, branch, may_modify, expected, confirm_only=confirm_only)
    url = f"https://github.com/{live}.git"
    check_push_url(git, url)
    if confirm_only:
        check_remote_ref(git, url, ref, commit)
        if recorded_push != commit:
            write_pushed(state, commit)
        return f"PR HEAD AND FORK BRANCH CONFIRMED {commit} -> {live}:{branch}"
    check_remote_ref(git, url, ref, expected)
    if recorded_push == commit:
        return f"ALREADY PUSHED {commit}"
    if not push:
        return f"CHECKED {commit} -> {live}:{branch}, lease {expected}"

    check_local(git, number, receipt, lease)
    git("push", "--no-follow-tags", f"--force-with-lease={ref}:{expected}", url, f"{commit}:{ref}")
    try:
        check_remote_ref(git, url, ref, commit)
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        raise ValueError(
            f"Push returned success but the fork branch could not be confirmed; pushed.txt unchanged. "
            f"Use --confirm-only {number}:{commit}: {error}"
        ) from error
    write_pushed(state, commit)
    return f"PUSHED; FORK BRANCH CONFIRMED {commit} -> {live}:{branch}"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--push", action="store_true", help="perform pushes after all checks for each PR")
    mode.add_argument("--reissue", action="store_true", help="issue a receipt for an already reviewed revision")
    mode.add_argument("--confirm-only", action="store_true", help="record an exact SHA already on the PR and fork branch; never push")
    parser.add_argument("--worktree", type=Path)
    parser.add_argument("--tree")
    parser.add_argument("--base")
    parser.add_argument("--previous-lease")
    parser.add_argument("targets", nargs="+", metavar="PR:SHA")
    args = parser.parse_args()
    targets = []
    seen = set()
    for target in args.targets:
        match = re.fullmatch(r"([1-9][0-9]*):([0-9a-f]{40})", target)
        if not match:
            parser.error(f"expected an explicit PR:SHA pair, got {target!r}")
        number, sha = int(match[1]), match[2]
        if number in seen:
            parser.error(f"PR #{number} appears twice")
        seen.add(number)
        targets.append((number, sha))

    reissue_args = (args.tree, args.base, args.previous_lease)
    if args.reissue:
        if args.push or len(targets) != 1 or args.worktree is None or not args.worktree.is_absolute() \
                or not all(value and SHA.fullmatch(value) for value in reissue_args):
            parser.error("--reissue requires one PR:SHA, absolute --worktree, --tree, --base and --previous-lease; no --push")
        try:
            print(reissue(*targets[0], *reissue_args, args.worktree, json.load(sys.stdin)))
        except (ValueError, OSError, subprocess.SubprocessError) as error:
            print(f"BLOCKED: {error}", file=sys.stderr)
            return 1
        return 0
    if args.worktree is not None or any(reissue_args):
        parser.error("worktree, tree, base and previous lease apply only to --reissue")

    failed = False
    for number, sha in targets:
        try:
            print(f"#{number}: {process(number, sha, args.push, confirm_only=args.confirm_only)}", flush=True)
        except (ValueError, OSError, subprocess.SubprocessError) as error:
            print(f"#{number}: BLOCKED: {error}", flush=True)
            failed = True
    return int(failed)


if __name__ == "__main__":
    raise SystemExit(main())
