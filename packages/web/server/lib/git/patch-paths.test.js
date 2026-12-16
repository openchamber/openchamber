import { describe, expect, it } from 'vitest';
import { splitPatchByFile } from './patch-paths.js';

describe('splitPatchByFile', () => {
  // Git quotes a name with a byte outside ASCII and escapes the byte; a name
  // with a space also gets a tab after it.
  it('keys a file git quotes by its real name', () => {
    const diff = [
      'diff --git "a/caf\\303\\251.ts" "b/caf\\303\\251.ts"', '--- "a/caf\\303\\251.ts"', '+++ "b/caf\\303\\251.ts"', '@@ -1 +1 @@', '-a', '+b',
      'diff --git a/plain.ts "b/cr\\303\\250me.ts"', 'similarity index 100%', 'rename from plain.ts', 'rename to "cr\\303\\250me.ts"',
      'diff --git "a/\\303\\251 x.ts" "b/\\303\\251 x.ts"', 'deleted file mode 100644', '--- "a/\\303\\251 x.ts"\t', '+++ /dev/null', '@@ -1 +0,0 @@', '-z',
      'diff --git "a/\\303\\251 y.sh" "b/\\303\\251 y.sh"', 'old mode 100644', 'new mode 100755',
      'diff --git a/old b/part.ts b/new.ts', 'similarity index 100%', 'copy from old b/part.ts', 'copy to new.ts', '',
    ].join('\n');
    expect([...splitPatchByFile(diff).keys()]).toEqual(['café.ts', 'crème.ts', 'é x.ts', 'é y.sh', 'new.ts']);
  });

  it('splits at line feeds alone, so text after a bare carriage return stays in its file', () => {
    const content = 'diff --git a/notes.md b/notes.md\n--- a/notes.md\n+++ b/notes.md\n@@ -1 +1 @@\n-a\n+b\rdiff --git a/decoy.md b/decoy.md\n';
    expect([...splitPatchByFile(content)]).toEqual([['notes.md', content]]);
  });

  // Bytes that are not UTF-8 keep git's escapes, the text a file literally
  // named with a backslash would have.
  it('never lets a name that is not UTF-8 take the patch of a file named like its escapes', () => {
    const literal = 'diff --git "a/bad\\\\200.ts" "b/bad\\\\200.ts"\n--- "a/bad\\\\200.ts"\n+++ "b/bad\\\\200.ts"\n@@ -1 +1 @@\n-a\n+b\n';
    const invalid = 'diff --git "a/bad\\200.ts" "b/bad\\200.ts"\n--- "a/bad\\200.ts"\n+++ "b/bad\\200.ts"\n@@ -1 +1 @@\n-a\n+b\n';
    expect([...splitPatchByFile(`${literal}${invalid}`)]).toEqual([['bad\\200.ts', literal]]);
  });
});
