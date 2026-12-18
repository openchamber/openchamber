#!/usr/bin/env python3
"""Cross-check text merging against all minimum edit scripts for short inputs."""

import argparse
from functools import lru_cache
from itertools import product
import json
from pathlib import Path
import subprocess
import tempfile
import time

from compose import ALIGNMENT_CELL_LIMIT, alignment_edits, band_cells, merge_text, remove_tree


LAB = Path(__file__).resolve().parents[1] / "lab"


def reference_alignment(before, after):
    @lru_cache(None)
    def solve(i, j):
        if i == len(before) and j == len(after):
            return 0, [()]
        moves = []
        if i < len(before):
            moves.append(("delete", i + 1, j, 1))
        if j < len(after):
            moves.append(("insert", i, j + 1, 1))
        if i < len(before) and j < len(after):
            kind = "keep" if before[i] == after[j] else "replace"
            moves.append((kind, i + 1, j + 1, int(kind != "keep")))
        answers = []
        for kind, x, y, cost in moves:
            tail_cost, tails = solve(x, y)
            answers.append((cost + tail_cost, [((kind, x, y), *tail) for tail in tails]))
        minimum = min(cost for cost, _ in answers)
        paths = [path for cost, alternatives in answers if cost == minimum for path in alternatives]
        return minimum, paths[:2]

    _, choices = solve(0, 0)
    if len(choices) != 1:
        return None
    result = []
    start = previous = (0, 0)
    for kind, i, j in (*choices[0], ("keep", len(before) + 1, len(after) + 1)):
        if kind == "keep":
            if previous != start:
                result.append((start[0], previous[0], after[start[1]:previous[1]]))
            start = (i, j)
        previous = (i, j)
    return result


def reference_merge(base, left, right):
    if left is None or right is None:
        return None
    replacements = {}
    used_lines = set()
    for start, end, new in set(left + right):
        used = set(range(start, end))
        if (start in replacements or used & used_lines
                or any(start < location < end for location in replacements)
                or start in used_lines):
            return None
        used_lines.update(used)
        replacements[start] = new
    result = []
    for index in range(len(base) + 1):
        if index in replacements:
            result.extend(replacements[index])
        if index < len(base) and index not in used_lines:
            result.append(base[index])
    if any(not line.endswith("\n") for line in result[:-1]):
        return None
    return "".join(result).encode()


def variants(limit):
    for length in range(limit + 1):
        for rows in product(("a\n", "b\n"), repeat=length):
            yield rows
            if length:
                yield (*rows[:-1], rows[-1][:-1])


def text(rows):
    return "".join(rows).encode()


def long_cases():
    results = []
    for count in (2000, 8000):
        before = [f"row {index}\n" for index in range(count)]
        low, high = count // 5, count * 4 // 5
        changed_left, changed_right = before.copy(), before.copy()
        changed_left[low] = "left revised\n"
        changed_right[high] = "right revised\n"
        inserts = ["left inserted\n", "second left insert\n"]
        repeated = ["again\n"] * count
        cases = [
            ("separated substitutions", before, changed_left, changed_right,
             changed_left[:high] + changed_right[high:]),
            ("distant insertion and deletion", before, before[:low] + inserts + before[low:],
             before[:high] + before[high + 1:], before[:low] + inserts + before[low:high] + before[high + 1:]),
            ("substitutions in repeated lines", repeated, repeated[:low] + ["left\n"] + repeated[low + 1:],
             repeated[:high] + ["right\n"] + repeated[high + 1:],
             repeated[:low] + ["left\n"] + repeated[low + 1:high] + ["right\n"] + repeated[high + 1:]),
            ("ambiguous insertion in repeated lines", repeated, repeated + ["again\n"],
             repeated[:high] + ["right\n"] + repeated[high + 1:], None),
        ]
        for label, base, first, second, expected in cases:
            start = time.perf_counter()
            orders = [[text(first), text(second)], [text(second), text(first)]]
            for order in orders:
                assert merge_text(text(base), order) == (text(expected) if expected is not None else None)
            results.append({"lines": count, "case": label, "full_grid_cells": (count + 1) ** 2,
                            "both_orders_seconds": round(time.perf_counter() - start, 4),
                            "result": "merged" if expected else "ambiguous"})
    return results


def prove_budget(parent):
    private = Path(tempfile.mkdtemp(prefix=".merge-budget-", dir=parent))
    try:
        source = private / "base"
        store = private / "store"
        command = [LAB, "--store", store]
        source.mkdir()
        (source / "text").write_text("base\n" * 8000)
        subprocess.run([*command, "base", "budget", source], check=True, capture_output=True)
        for author, line in (("alpha", "left\n"), ("beta", "right\n")):
            draft = private / author
            draft.mkdir()
            (draft / "text").write_text(line * 8000)
            subprocess.run([*command, "edit", author, draft, "text"], check=True, capture_output=True)
        start = time.perf_counter()
        result = subprocess.run([*command, "preview", "alpha", "beta"], text=True, capture_output=True, timeout=45)
        receipt = json.loads(result.stdout)
        assert result.returncode == 2 and receipt["status"] == "alignment-budget"
        assert receipt["conflicts"][0]["reason"] == "alignment-budget"
        return {"exit": result.returncode, "status": receipt["status"],
                "detail": receipt["conflicts"][0]["detail"], "seconds": round(time.perf_counter() - start, 4)}
    finally:
        remove_tree(private)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("receipt", type=Path)
    args = parser.parse_args()
    checked = 0
    merged = 0
    alignments = 0
    candidates = list(variants(3))
    for n, m, width in product(range(9), repeat=3):
        expected = sum(abs(i - j) <= width for i in range(n + 1) for j in range(m + 1))
        assert band_cells(n, m, width) == expected
    for before in variants(3):
        expectations = {}
        for candidate in candidates:
            expectations[candidate] = reference_alignment(before, candidate)
            assert alignment_edits(before, candidate) == expectations[candidate], (before, candidate)
            alignments += 1
        for first, second in product(candidates, repeat=2):
            expected = reference_merge(before, expectations[first], expectations[second])
            original = "".join(before).encode()
            versions = ["".join(first).encode(), "".join(second).encode()]
            actual = merge_text(original, versions)
            assert actual == expected, (before, first, second, actual, expected)
            checked += 1
            merged += actual is not None
    reported = [
        (b"a\na\na\n", [b"X\na\na\n", b"a\nY\na\n"], b"X\nY\na\n"),
        (b"a\nb\na\n", [b"a\na\nX\na\n", b"a\nb\nY\n"], None),
        (b"a\nb\n", [b"a\nb", b"a\nb\nc\n"], None),
    ]
    for before, versions, expected in reported:
        assert merge_text(before, versions) == expected
        assert merge_text(before, versions[::-1]) == expected
    result = {"alignments": alignments, "ordered_pairs": checked, "accepted": merged,
              "rejected": checked - merged, "reported_examples_both_orders": len(reported),
              "long": long_cases(), "alignment_cell_limit": ALIGNMENT_CELL_LIMIT,
              "budget": prove_budget(args.receipt.parent.resolve())}
    args.receipt.write_text(json.dumps(result, indent=2, sort_keys=True) + "\n")
    print(result)


if __name__ == "__main__":
    main()
