import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

mock.module('vscode', () => ({
  extensions: { getExtension: () => undefined },
  Uri: { file: (fsPath) => ({ fsPath }) },
}));

const noDataDir = path.join(os.tmpdir(), 'openchamber-vscode-no-data-dir');
process.env.OPENCHAMBER_DATA_DIR = noDataDir;

const { createContributorProvenanceStore } = await import('../../host-shared/lib/git/contributor-provenance-storage.js');
const { createWorktree, getWorktreeBootstrapStatus, removeWorktree, teardownWorktree, waitForWorktreeRemoval } = await import('./gitService.ts?worktree-remove-test');

const tempDirs = [];

const createTempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-worktree-remove-'));
  tempDirs.push(dir);
  return dir;
};

const runGit = (cwd, args) =>
  execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

const canRunGit = () => {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};

const createRepositoryWithWorktree = () => {
  const repo = createTempDir();
  runGit(repo, ['init', '-b', 'main']);
  runGit(repo, ['config', 'user.email', 'test@example.com']);
  runGit(repo, ['config', 'user.name', 'Test']);
  runGit(repo, ['commit', '--allow-empty', '-m', 'init']);
  const worktreePath = path.join(createTempDir(), 'feature');
  runGit(repo, ['worktree', 'add', worktreePath, '-b', 'feature']);
  return { repo, worktreePath };
};

const withIsolatedOpenCodeData = async (run) => {
  const previousXdgDataHome = process.env.XDG_DATA_HOME;
  process.env.XDG_DATA_HOME = createTempDir();
  try {
    await run();
  } finally {
    if (previousXdgDataHome === undefined) {
      delete process.env.XDG_DATA_HOME;
    } else {
      process.env.XDG_DATA_HOME = previousXdgDataHome;
    }
  }
};

// The server's store in the data directory, written by the server's own code.
const withContributorStore = async (run) => {
  process.env.OPENCHAMBER_DATA_DIR = createTempDir();
  try {
    await run({ filePath: path.join(process.env.OPENCHAMBER_DATA_DIR, 'git-contributor-provenance.json') });
  } finally {
    process.env.OPENCHAMBER_DATA_DIR = noDataDir;
  }
};

const recordContributorFork = async (filePath, worktreePath) => {
  const gitDirectory = fs.realpathSync(runGit(worktreePath, ['rev-parse', '--absolute-git-dir']).trim());
  const store = createContributorProvenanceStore({
    filePath,
    resolveRepositoryIdentity: async () => ({ supported: true, repositoryId: 'repo_one' }),
    resolveGitPaths: async () => ({ supported: true, bare: false, gitDirectory }),
  });
  await store.compareAndSwap(worktreePath, 0, {
    kind: 'contributor-fork', remoteName: 'pr-alice', endpointFingerprint: 'endpoint_one', sourceSha: 'a'.repeat(40),
    sourceRef: 'refs/heads/feature/login', sourceProjectId: 'alice/app', targetProjectId: 'acme/app',
    provider: 'github', instance: 'github.com', accountId: 'account_one', bindingRevision: 3,
    primaryRemote: 'origin', projectId: 'acme/app', setupCommand: '',
  });
};

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('VS Code worktree removal instance disposal', () => {
  it('disposes the registered worktree instance before git removes the directory', async () => {
    if (!canRunGit()) return;

    await withIsolatedOpenCodeData(async () => {
      const { repo, worktreePath } = createRepositoryWithWorktree();
      const targetRealPath = fs.realpathSync(worktreePath);

      let observed = null;
      const disposeInstance = mock(async (directory) => {
        observed = {
          realPath: fs.realpathSync(directory),
          directoryExists: fs.existsSync(directory),
        };
      });

      await expect(removeWorktree(repo, {
        directory: worktreePath,
        disposeInstance,
      })).resolves.toBe(true);

      expect(disposeInstance).toHaveBeenCalledTimes(1);
      expect(observed).toEqual({ realPath: targetRealPath, directoryExists: true });
      expect(fs.existsSync(worktreePath)).toBe(false);
    });
  });

  it('runs the teardown command in the worktree first, and keeps the worktree when it fails', async () => {
    if (!canRunGit()) return;

    await withIsolatedOpenCodeData(async () => {
      const { repo, worktreePath } = createRepositoryWithWorktree();
      const scripts = createTempDir();
      const marker = path.join(scripts, 'teardown-cwd.txt');
      const failing = path.join(scripts, 'fail.cjs');
      const recording = path.join(scripts, 'record.cjs');
      fs.writeFileSync(failing, "process.stderr.write('stack still running\\n'); process.exit(3);\n");
      fs.writeFileSync(recording, `require('fs').writeFileSync(${JSON.stringify(marker)}, process.cwd());\n`);
      const run = (script) => `${JSON.stringify(process.execPath)} ${JSON.stringify(script)}`;
      const disposeInstance = mock(async () => undefined);

      await expect(removeWorktree(repo, { directory: worktreePath, teardownCommand: run(failing), disposeInstance }))
        .rejects.toThrow('stack still running');
      expect(fs.existsSync(path.join(worktreePath, '.git'))).toBe(true);
      expect(disposeInstance).not.toHaveBeenCalled();

      const targetRealPath = fs.realpathSync(worktreePath);
      await expect(removeWorktree(repo, { directory: worktreePath, teardownCommand: run(recording), disposeInstance })).resolves.toBe(true);
      expect(fs.readFileSync(marker, 'utf8')).toBe(targetRealPath);
      expect(fs.existsSync(worktreePath)).toBe(false);
    });
  });

  it('runs a teardown alone without removing anything, and reports a failure with its code', async () => {
    if (!canRunGit()) return;

    await withIsolatedOpenCodeData(async () => {
      const { repo, worktreePath } = createRepositoryWithWorktree();
      const scripts = createTempDir();
      const marker = path.join(scripts, 'ran.txt');
      const recording = path.join(scripts, 'record.cjs');
      fs.writeFileSync(recording, `require('fs').writeFileSync(${JSON.stringify(marker)}, process.cwd());\n`);

      await expect(teardownWorktree(repo, { directory: worktreePath, teardownCommand: `${JSON.stringify(process.execPath)} ${JSON.stringify(recording)}` })).resolves.toBe(true);
      expect(fs.readFileSync(marker, 'utf8')).toBe(fs.realpathSync(worktreePath));
      expect(fs.existsSync(path.join(worktreePath, '.git'))).toBe(true);

      await expect(teardownWorktree(repo, { directory: worktreePath, teardownCommand: 'exit 3' })).rejects.toMatchObject({ code: 'WORKTREE_TEARDOWN_FAILED' });
      await expect(removeWorktree(repo, { directory: worktreePath, teardownCommand: 'exit 3' })).rejects.toMatchObject({ code: 'WORKTREE_TEARDOWN_FAILED' });
      expect(fs.existsSync(path.join(worktreePath, '.git'))).toBe(true);
    });
  });

  it('never runs a teardown in a contributor fork, and removes it', async () => {
    if (!canRunGit()) return;

    await withIsolatedOpenCodeData(() => withContributorStore(async ({ filePath }) => {
      const { repo, worktreePath } = createRepositoryWithWorktree();
      await recordContributorFork(filePath, worktreePath);
      const marker = path.join(createTempDir(), 'ran.txt');
      const recording = path.join(path.dirname(marker), 'record.cjs');
      fs.writeFileSync(recording, `require('fs').writeFileSync(${JSON.stringify(marker)}, 'ran');\n`);
      const teardownCommand = `${JSON.stringify(process.execPath)} ${JSON.stringify(recording)}`;

      await expect(teardownWorktree(repo, { directory: worktreePath, teardownCommand })).resolves.toBe(true);
      await expect(removeWorktree(repo, { directory: worktreePath, teardownCommand })).resolves.toBe(true);

      expect(fs.existsSync(marker)).toBe(false);
      expect(fs.existsSync(worktreePath)).toBe(false);
    }));
  });

  it('runs the teardown of a checkout the store does not list as a fork', async () => {
    if (!canRunGit()) return;

    await withIsolatedOpenCodeData(() => withContributorStore(async ({ filePath }) => {
      const { repo, worktreePath } = createRepositoryWithWorktree();
      await recordContributorFork(filePath, runGit(repo, ['rev-parse', '--show-toplevel']).trim());
      const marker = path.join(createTempDir(), 'ran.txt');
      const recording = path.join(path.dirname(marker), 'record.cjs');
      fs.writeFileSync(recording, `require('fs').writeFileSync(${JSON.stringify(marker)}, 'ran');\n`);

      await teardownWorktree(repo, { directory: worktreePath, teardownCommand: `${JSON.stringify(process.execPath)} ${JSON.stringify(recording)}` });

      expect(fs.existsSync(marker)).toBe(true);
    }));
  });

  it('runs nothing and keeps the worktree when the store cannot be read', async () => {
    if (!canRunGit()) return;

    await withIsolatedOpenCodeData(() => withContributorStore(async ({ filePath }) => {
      const { repo, worktreePath } = createRepositoryWithWorktree();
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, '{', { mode: 0o600 });
      const marker = path.join(createTempDir(), 'ran.txt');
      const recording = path.join(path.dirname(marker), 'record.cjs');
      fs.writeFileSync(recording, `require('fs').writeFileSync(${JSON.stringify(marker)}, 'ran');\n`);

      await expect(removeWorktree(repo, { directory: worktreePath, teardownCommand: `${JSON.stringify(process.execPath)} ${JSON.stringify(recording)}` }))
        .rejects.toMatchObject({ code: 'WORKTREE_TEARDOWN_FAILED' });

      expect(fs.existsSync(marker)).toBe(false);
      expect(fs.existsSync(path.join(worktreePath, '.git'))).toBe(true);
    }));
  });

  it('holds requests for the worktree folders from the release until the removal settles', async () => {
    if (!canRunGit()) return;

    await withIsolatedOpenCodeData(async () => {
      const { repo, worktreePath } = createRepositoryWithWorktree();
      const settledAfter = (promise) => promise.then(() => 'settled');
      const pendingAfter = (ms) => new Promise((resolve) => setTimeout(() => resolve('pending'), ms));
      let insideHold = null;
      const observed = {};
      const disposeInstance = mock(async () => {
        insideHold = waitForWorktreeRemoval(path.join(worktreePath, 'sub'));
        observed.inside = await Promise.race([settledAfter(insideHold), pendingAfter(50)]);
        observed.project = await Promise.race([settledAfter(waitForWorktreeRemoval(repo)), pendingAfter(50)]);
      });

      await expect(removeWorktree(repo, { directory: worktreePath, disposeInstance })).resolves.toBe(true);

      expect(observed).toEqual({ inside: 'pending', project: 'settled' });
      await expect(insideHold).resolves.toBeUndefined();
    });
  });

  // Windows reports a folder held by another process as "Permission denied";
  // a read-only directory gives git the same failure on macOS and Linux.
  it('releases the worktree instance again before retrying a busy removal', async () => {
    if (!canRunGit() || process.platform === 'win32' || process.getuid?.() === 0) return;

    const platform = Object.getOwnPropertyDescriptor(process, 'platform');
    await withIsolatedOpenCodeData(async () => {
      const repo = createTempDir();
      runGit(repo, ['init', '-b', 'main']);
      runGit(repo, ['config', 'user.email', 'test@example.com']);
      runGit(repo, ['config', 'user.name', 'Test']);
      runGit(repo, ['commit', '--allow-empty', '-m', 'init']);
      // Created the way the app does, inside the data-dir worktree root.
      const { path: worktreePath } = await createWorktree(repo, { mode: 'new', branchName: 'busy-release', worktreeName: 'busy-release' });
      // Its background checkout must finish before the platform is faked below.
      const deadline = Date.now() + 10_000;
      while ((await getWorktreeBootstrapStatus(worktreePath)).status === 'pending' && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      const held = path.join(worktreePath, 'held');
      fs.mkdirSync(held);
      fs.writeFileSync(path.join(held, 'file.txt'), 'held');
      fs.chmodSync(held, 0o555);

      // The second release is the one that frees the folder.
      const disposeInstance = mock(async () => {
        if (disposeInstance.mock.calls.length === 2) fs.chmodSync(held, 0o755);
      });
      Object.defineProperty(process, 'platform', { ...platform, value: 'win32' });
      try {
        await expect(removeWorktree(repo, { directory: worktreePath, disposeInstance })).resolves.toBe(true);
      } finally {
        Object.defineProperty(process, 'platform', platform);
      }

      expect(disposeInstance).toHaveBeenCalledTimes(2);
      expect(fs.existsSync(worktreePath)).toBe(false);
    });
  }, 30_000);

  it('warns about a failed instance disposal and still removes the worktree', async () => {
    if (!canRunGit()) return;

    await withIsolatedOpenCodeData(async () => {
      const { repo, worktreePath } = createRepositoryWithWorktree();
      const disposeInstance = mock(async () => {
        throw new Error('OpenCode API URL is not available');
      });
      const warnSpy = spyOn(console, 'warn').mockImplementation(() => {});

      try {
        await expect(removeWorktree(repo, {
          directory: worktreePath,
          disposeInstance,
        })).resolves.toBe(true);

        expect(disposeInstance).toHaveBeenCalledTimes(1);
        expect(fs.existsSync(worktreePath)).toBe(false);
        expect(warnSpy).toHaveBeenCalledTimes(1);
        // The warn message carries the path git reported in `worktree list
        // --porcelain`, which uses forward slashes on Windows while
        // `worktreePath` is built with `path.join` (backslashes there). Compare
        // separator-insensitively so the assertion holds on both platforms.
        const warnMessage = String(warnSpy.mock.calls[0][0]).replaceAll('\\', '/');
        expect(warnMessage).toContain(worktreePath.replaceAll('\\', '/'));
        expect(warnSpy.mock.calls[0][1]).toBe('OpenCode API URL is not available');
      } finally {
        warnSpy.mockRestore();
      }
    });
  });

  it('keeps a branch another checkout holds and still removes the worktree', async () => {
    if (!canRunGit()) return;

    await withIsolatedOpenCodeData(async () => {
      const { repo, worktreePath } = createRepositoryWithWorktree();
      runGit(worktreePath, ['checkout', '--ignore-other-worktrees', 'main']);

      await expect(removeWorktree(repo, { directory: worktreePath, deleteLocalBranch: true })).resolves.toBe(true);

      expect(fs.existsSync(worktreePath)).toBe(false);
      expect(runGit(repo, ['branch', '--list', 'main']).trim()).toContain('main');
    });
  });

  it('keeps the branch a remote names as its default', async () => {
    if (!canRunGit()) return;

    await withIsolatedOpenCodeData(async () => {
      const { repo, worktreePath } = createRepositoryWithWorktree();
      runGit(repo, ['update-ref', 'refs/remotes/origin/feature', 'feature']);
      runGit(repo, ['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/feature']);

      await expect(removeWorktree(repo, { directory: worktreePath, deleteLocalBranch: true })).resolves.toBe(true);

      expect(fs.existsSync(worktreePath)).toBe(false);
      expect(runGit(repo, ['branch', '--list', 'feature']).trim()).toContain('feature');
    });
  });

  it('never disposes the primary workspace', async () => {
    if (!canRunGit()) return;

    await withIsolatedOpenCodeData(async () => {
      const repo = createTempDir();
      runGit(repo, ['init', '-b', 'main']);
      runGit(repo, ['config', 'user.email', 'test@example.com']);
      runGit(repo, ['config', 'user.name', 'Test']);
      runGit(repo, ['commit', '--allow-empty', '-m', 'init']);

      const disposeInstance = mock(async () => {});
      await expect(removeWorktree(repo, {
        directory: repo,
        disposeInstance,
      })).rejects.toThrow('Cannot remove the primary workspace');
      expect(disposeInstance).not.toHaveBeenCalled();
    });
  });

  it('does not dispose for a path that is not a registered linked worktree', async () => {
    if (!canRunGit()) return;

    await withIsolatedOpenCodeData(async () => {
      const repo = createTempDir();
      runGit(repo, ['init', '-b', 'main']);
      runGit(repo, ['config', 'user.email', 'test@example.com']);
      runGit(repo, ['config', 'user.name', 'Test']);
      runGit(repo, ['commit', '--allow-empty', '-m', 'init']);
      const unregistered = createTempDir();

      const disposeInstance = mock(async () => {});
      await expect(removeWorktree(repo, {
        directory: unregistered,
        disposeInstance,
      })).resolves.toBe(true);
      expect(disposeInstance).not.toHaveBeenCalled();
    });
  });
});
