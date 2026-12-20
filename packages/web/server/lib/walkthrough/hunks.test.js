import { describe, expect, it } from 'vitest';
import { parseDiffFiles, indexHunks, listHunkIds } from './hunks.js';

const TWO_FILE_DIFF = `diff --git a/src/a.ts b/src/a.ts
index 1111111..2222222 100644
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,3 +1,4 @@
 const a = 1;
+const b = 2;
 const c = 3;
 const d = 4;
@@ -20,2 +21,2 @@
-const old = true;
+const next = true;
diff --git a/src/b.ts b/src/b.ts
new file mode 100644
index 0000000..3333333
--- /dev/null
+++ b/src/b.ts
@@ -0,0 +1,2 @@
+export const x = 1;
+export const y = 2;
`;

describe('parseDiffFiles', () => {
  it('splits files and hunks with line ranges and counts', () => {
    const { files } = parseDiffFiles(TWO_FILE_DIFF, 'working');

    expect(files.map((file) => file.path)).toEqual(['src/a.ts', 'src/b.ts']);
    expect(files[0].hunks).toHaveLength(2);
    expect(files[0].hunks[0]).toMatchObject({
      oldStart: 1,
      oldLines: 3,
      newStart: 1,
      newLines: 4,
      added: 1,
      deleted: 0,
    });
    expect(files[0].hunks[1]).toMatchObject({ added: 1, deleted: 1 });
    expect(files[1].status).toBe('added');
    expect(files[1].hunks[0]).toMatchObject({ added: 2, deleted: 0 });
  });

  it('produces a standalone applicable patch per hunk', () => {
    const { files } = parseDiffFiles(TWO_FILE_DIFF, 'working');
    const patch = files[0].hunks[1].patch;

    expect(patch.startsWith('diff --git a/src/a.ts b/src/a.ts')).toBe(true);
    expect(patch).toContain('--- a/src/a.ts');
    expect(patch).toContain('+++ b/src/a.ts');
    expect((patch.match(/^@@/gm) || [])).toHaveLength(1);
    expect(patch).toContain('+const next = true;');
    expect(patch).not.toContain('const b = 2;');
  });

  it('keeps ids stable across reparses of identical input', () => {
    const first = listHunkIds(parseDiffFiles(TWO_FILE_DIFF, 'working').files);
    const second = listHunkIds(parseDiffFiles(TWO_FILE_DIFF, 'working').files);

    expect(first).toEqual(second);
    expect(new Set(first).size).toBe(first.length);
  });

  it('keeps an untouched hunk addressable when a neighbour changes', () => {
    const before = parseDiffFiles(TWO_FILE_DIFF, 'working').files[0].hunks;
    const edited = TWO_FILE_DIFF.replace('+const next = true;', '+const next = false;');
    const after = parseDiffFiles(edited, 'working').files[0].hunks;

    // The unrelated first hunk survives; only the edited one loses its id.
    expect(after[0].id).toBe(before[0].id);
    expect(after[1].id).not.toBe(before[1].id);
  });

  it('separates identical hunks in different scopes', () => {
    const staged = parseDiffFiles(TWO_FILE_DIFF, 'staged').files[0].hunks[0].id;
    const working = parseDiffFiles(TWO_FILE_DIFF, 'working').files[0].hunks[0].id;

    expect(staged).not.toBe(working);
  });

  it('records renames and deletions', () => {
    const renamed = `diff --git a/src/old.ts b/src/new.ts
similarity index 90%
rename from src/old.ts
rename to src/new.ts
--- a/src/old.ts
+++ b/src/new.ts
@@ -1,1 +1,1 @@
-const a = 1;
+const a = 2;
diff --git a/src/gone.ts b/src/gone.ts
deleted file mode 100644
--- a/src/gone.ts
+++ /dev/null
@@ -1,1 +0,0 @@
-const gone = true;
`;

    const { files } = parseDiffFiles(renamed, 'working');

    expect(files[0]).toMatchObject({ path: 'src/new.ts', oldPath: 'src/old.ts', status: 'renamed' });
    expect(files[1]).toMatchObject({ path: 'src/gone.ts', status: 'deleted' });
  });

  // Git quotes a name with a byte outside ASCII, a double quote or a backslash in
  // the patch header and escapes those bytes.
  it('names a file git quotes by its real name', () => {
    const quoted = String.raw`diff --git "a/caf\303\251.ts" "b/caf\303\251.ts"
index cc798ff..66d48fc 100644
--- "a/caf\303\251.ts"
+++ "b/caf\303\251.ts"
@@ -1 +1 @@
-export const a = 1;
+export const a = 2;
diff --git a/plain.ts "b/cr\303\250me.ts"
similarity index 100%
copy from plain.ts
copy to "cr\303\250me.ts"
diff --git "a/we\"ird.ts" "b/we\"ird.ts"
new file mode 100644
index 0000000..587be6b
--- /dev/null
+++ "b/we\"ird.ts"
@@ -0,0 +1 @@
+x
diff --git a/old b/part.ts "b/caf\303\251 2.ts"
similarity index 75%
rename from old b/part.ts
rename to "caf\303\251 2.ts"
diff --git "a/bad\200.ts" "b/bad\200.ts"
index 1275430..5ea2ed4 100644
--- "a/bad\200.ts"
+++ "b/bad\200.ts"
@@ -1 +1 @@
-same
+changed
diff --git "a/caf\303\251 3.ts" b/cafe.ts
similarity index 100%
copy from "caf\303\251 3.ts"
copy to cafe.ts
diff --git "a/tab\there.ts" "b/tab\there.ts"
index 587be6b..975fbec 100644
--- "a/tab\there.ts"
+++ "b/tab\there.ts"
@@ -1 +1 @@
-x
+y
diff --git a/x b/y.sh b/x b/y.sh
old mode 100644
new mode 100755
diff --git a/old b/part.ts b/new.ts
similarity index 100%
copy from old b/part.ts
copy to new.ts
diff --git a/x b/x b/x b/x
similarity index 90%
rename from x
rename to x b/x b/x
--- a/x
+++ b/x b/x b/x
@@ -1 +1 @@
-a
+b
`;

    const { files } = parseDiffFiles(quoted, 'working');

    expect(files.map(({ path, oldPath }) => ({ path, oldPath }))).toEqual([
      { path: 'café.ts', oldPath: null },
      { path: 'crème.ts', oldPath: 'plain.ts' },
      { path: 'we"ird.ts', oldPath: null },
      { path: 'café 2.ts', oldPath: 'old b/part.ts' },
      // Bytes that are not UTF-8 keep git's quoted text.
      { path: String.raw`"bad\200.ts"`, oldPath: null },
      { path: 'cafe.ts', oldPath: 'café 3.ts' },
      { path: 'tab\there.ts', oldPath: null },
      { path: 'x b/y.sh', oldPath: null },
      { path: 'new.ts', oldPath: 'old b/part.ts' },
      { path: 'x b/x b/x', oldPath: 'x' },
    ]);
    expect(files.at(-1).hunks[0].id).toMatch(/^working:x b\/x b\/x:/);
  });

  // A name that is not UTF-8 shows in git's quotes, the text of a file literally
  // named with those quotes; z.ts keeps both hunks off the patch's last line.
  it('gives a name that is not UTF-8 hunks of its own beside a file shown with the same text', () => {
    const edit = '@@ -1 +1 @@\n-one\n+two\n';
    const patch = [String.raw`"a/\"bad\\200.ts\"" "b/\"bad\\200.ts\""`, String.raw`"a/bad\200.ts" "b/bad\200.ts"`, 'a/z.ts b/z.ts']
      .map((names) => `diff --git ${names}\n${edit}`).join('');

    expect(new Set(listHunkIds(parseDiffFiles(patch, 'working').files)).size).toBe(3);
  });

  it('marks binary files and gives them no hunks', () => {
    const binary = `diff --git a/logo.png b/logo.png
index 1111111..2222222 100644
Binary files a/logo.png and b/logo.png differ
`;

    const { files } = parseDiffFiles(binary, 'working');

    expect(files[0]).toMatchObject({ path: 'logo.png', binary: true });
    expect(files[0].hunks).toHaveLength(0);
  });

  it('returns nothing for empty or whitespace input', () => {
    expect(parseDiffFiles('', 'working').files).toEqual([]);
    expect(parseDiffFiles('   \n', 'working').files).toEqual([]);
    expect(parseDiffFiles(undefined, 'working').files).toEqual([]);
  });
});

describe('indexHunks', () => {
  it('maps every id to its hunk with the owning file path', () => {
    const { files } = parseDiffFiles(TWO_FILE_DIFF, 'working');
    const index = indexHunks(files);

    expect(index.size).toBe(3);
    for (const [id, hunk] of index) {
      expect(hunk.id).toBe(id);
      expect(hunk.path).toBeTruthy();
    }
  });
});
