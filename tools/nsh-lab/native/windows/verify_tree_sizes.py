import os, sys
manifest_path, source = sys.argv[1], sys.argv[2]
expected = {}
symlinks = {}
with open(manifest_path, encoding="utf-8") as f:
    for line in f:
        line = line.rstrip("\n")
        if not line:
            continue
        meta, path = line.split("\t", 1)
        parts = meta.split()
        mode, typ, sha, size = parts[0], parts[1], parts[2], int(parts[3])
        if typ != "blob":
            raise SystemExit(f"unexpected non-blob entry {line}")
        if path in expected or path in symlinks: raise SystemExit("duplicate manifest entry")
        if mode == "120000":
            symlinks[path] = size
        else:
            expected[path] = size
if not (expected or symlinks) or not os.path.isdir(source): raise SystemExit("empty manifest or missing source")
actual = {}
seen_links = {}
for root, dirs, files in os.walk(source, followlinks=False):
    for name in files + [d for d in dirs if os.path.islink(os.path.join(root, d))]:
        full = os.path.join(root, name)
        rel = os.path.relpath(full, source).replace("\\", "/")
        if os.path.islink(full):
            target = os.readlink(full).replace("\\", "/")
            seen_links[rel] = len(target.encode())
        else:
            actual[rel] = os.path.getsize(full)
missing = sorted(set(expected) - set(actual))
extra = sorted(set(actual) - set(expected))
diffs = [(p, expected[p], actual[p]) for p in set(expected) & set(actual) if expected[p] != actual[p]]
link_missing = sorted(set(symlinks) - set(seen_links))
link_extra = sorted(set(seen_links) - set(symlinks))
link_diffs = [(p, symlinks[p], seen_links[p]) for p in set(symlinks) & set(seen_links) if symlinks[p] != seen_links[p]]
print(f"regular={len(expected)} extracted={len(actual)} missing={len(missing)} extra={len(extra)} diffs={len(diffs)} symlinks={len(symlinks)} seen_links={len(seen_links)} link_missing={len(link_missing)} link_extra={len(link_extra)} link_diffs={len(link_diffs)}")
if missing or extra or diffs or link_missing or link_extra or link_diffs:
    print("missing", missing[:5], "extra", extra[:5], "diffs", diffs[:5], "link_missing", link_missing[:5], "link_extra", link_extra[:5], "link_diffs", link_diffs[:5])
    raise SystemExit(1)
print("TREE_SIZE_MANIFEST_OK")
