import hashlib, os, sys
manifest_path, source = sys.argv[1], sys.argv[2]
expected = {}
with open(manifest_path, encoding="utf-8") as f:
    for line in f:
        line = line.rstrip("\n")
        if not line:
            continue
        meta, path = line.split("\t", 1)
        mode, typ, sha = meta.split()
        if typ != "blob":
            raise SystemExit(f"unexpected non-blob entry {line}")
        if path in expected: raise SystemExit("duplicate manifest entry")
        expected[path] = (mode == "120000", sha)
if not expected or not os.path.isdir(source): raise SystemExit("empty manifest or missing source")
actual = {}
for root, dirs, files in os.walk(source):
    for name in files + [d for d in dirs if os.path.islink(os.path.join(root, d))]:
        full = os.path.join(root, name)
        rel = os.path.relpath(full, source).replace("\\", "/")
        h = hashlib.sha1()
        if os.path.islink(full):
            target = os.readlink(full).replace("\\", "/").encode()
            h.update(f"blob {len(target)}\0".encode())
            h.update(target)
        else:
            size = os.path.getsize(full)
            h.update(f"blob {size}\0".encode())
            with open(full, "rb") as f:
                while True:
                    b = f.read(1024 * 1024)
                    if not b:
                        break
                    h.update(b)
        actual[rel] = (os.path.islink(full), h.hexdigest())
missing = sorted(set(expected) - set(actual))
extra = sorted(set(actual) - set(expected))
diff = sorted(p for p in set(expected) & set(actual) if expected[p] != actual[p])
print(f"manifest_files={len(expected)} extracted_files={len(actual)} missing={len(missing)} extra={len(extra)} diff={len(diff)}")
if missing or extra or diff:
    print("missing", missing[:5], "extra", extra[:5], "diff", diff[:5])
    raise SystemExit(1)
print("TREE_MANIFEST_OK")
