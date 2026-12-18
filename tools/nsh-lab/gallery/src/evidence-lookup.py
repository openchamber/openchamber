"""Read the published gallery evidence without refreshing the discovery index."""

import argparse
import json
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("unit", nargs="?")
    parser.add_argument("id", nargs="?")
    parser.add_argument("--kind", choices=("state", "recipe"))
    parser.add_argument("--summary", action="store_true")
    args = parser.parse_args()
    if args.summary == bool(args.unit):
        parser.error("supply UNIT [ID] or --summary")

    folder = Path(__file__).resolve().parent.parent / "evidence" / "handoff"
    recheck_path = folder / "recipe-rechecks.json"
    rechecks = json.loads(recheck_path.read_text()) if recheck_path.exists() else None
    paint_path = folder / "paint-rechecks.json"
    paint = json.loads(paint_path.read_text()) if paint_path.exists() else None
    results = []
    for kind in ("state", "recipe"):
        if args.kind and kind != args.kind:
            continue
        index = json.loads((folder / f"{kind}s.json").read_text())
        if args.summary:
            results.append({"kind": kind, **index["summary"]})
            if kind == "recipe" and rechecks:
                results.append({"kind": "recipe-recheck", **rechecks["summary"]})
            if kind == "recipe" and paint:
                results.append({"kind": "paint-recheck", **paint["summary"]})
            continue
        for values in index["rows"]:
            if values[0] != args.unit or (args.id and values[1] != args.id):
                continue
            row = dict(zip(index["columns"], values))
            row["evidence"] = index["sources"][row.pop("source")]
            mask = row.pop("themes")
            row["verifiedThemes"] = [
                theme for bit, theme in ((1, "light"), (2, "dark")) if mask & bit
            ]
            if kind == "recipe" and rechecks:
                evidence = rechecks["keys"].get(f"{row['unit']}:{row['id']}")
                if evidence:
                    row["structuredRecheck"] = {
                        **evidence,
                        "source": rechecks["sources"][evidence["source"]],
                    }
            if kind == "recipe" and paint:
                evidence = paint["keys"].get(f"{row['unit']}:{row['id']}")
                if evidence:
                    row["stablePaintRecheck"] = {**evidence, "source": paint["source"]}
            results.append({"kind": kind, **row})
    print(json.dumps(results, indent=2))
    return 0 if results else 1


if __name__ == "__main__":
    raise SystemExit(main())
