import { describe, expect, it } from 'bun:test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { extractPatchTargetPath } from './gitHunkTarget';

// Git quotes the name of café.ts in the patch header.
describe('the file a VS Code hunk patch targets', () => {
  it('is the real name of a file git quotes', () => {
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-hunk-'));
    try {
      const runGit = (args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      runGit(['init', '-b', 'main']);
      fs.writeFileSync(path.join(repo, 'café.ts'), 'one\n');
      runGit(['add', '.']);
      runGit(['-c', 'user.email=test@example.com', '-c', 'user.name=Test User', 'commit', '-m', 'Initial commit']);
      fs.writeFileSync(path.join(repo, 'café.ts'), 'two\n');
      expect(extractPatchTargetPath(runGit(['diff', '--', 'café.ts']))).toBe('café.ts');
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it('keeps a literal backslash and ignores marker-like hunk content', () => {
    const patch = 'diff --git "a/dir\\\\notes.ts" "b/dir\\\\notes.ts"\n--- "a/dir\\\\notes.ts"\n+++ "b/dir\\\\notes.ts"\n@@ -1 +1 @@\n-old\n+++ b/decoy.ts\n';
    expect(extractPatchTargetPath(patch)).toBe('dir\\notes.ts');
  });

  it('does not identify an unreadable name by its escaped spelling', () => {
    const patch = 'diff --git "a/bad\\200.ts" "b/bad\\200.ts"\n--- "a/bad\\200.ts"\n+++ "b/bad\\200.ts"\n@@ -1 +1 @@\n-old\n+new\n';
    expect(extractPatchTargetPath(patch)).toBeNull();
  });
});
