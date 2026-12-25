import { afterEach, describe, expect, it, mock } from 'bun:test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Starts without the VS Code Git extension (the raw-status fallback); a test
// installs a fake one to read through the Git API instead.
let gitExtension;
mock.module('vscode', () => ({
  extensions: { getExtension: () => gitExtension },
  Uri: { file: (fsPath) => ({ fsPath }) },
}));

const { handleStandardGitBridgeMessage } = await import('./bridge-git-runtime');

const tempDirs = [];

const createTempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-git-'));
  tempDirs.push(dir);
  return dir;
};

const runGit = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

const canRunGit = () => {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// The extension caches the Git API it gets first, so every test reads the
// repository it set through the same fake.
let apiRepository;
const useGitApi = (root, state) => {
  apiRepository = { rootUri: { fsPath: root }, state };
  gitExtension ??= {
    isActive: true,
    exports: {
      enabled: true,
      onDidChangeEnablement: () => ({ dispose() {} }),
      getAPI: () => ({ git: { path: 'git' }, getRepository: () => apiRepository, openRepository: async () => apiRepository }),
    },
  };
};

const readStatus = async (directory) => {
  const response = await handleStandardGitBridgeMessage({ id: '1', type: 'api:git/status', payload: { directory } });
  expect(response?.success).toBe(true);
  return response.data;
};

// Runs before a fake Git API is installed: only the raw-status fallback reads this line.
it('names the branch of a repository without commits', async () => {
  if (!canRunGit()) return;
  const repo = createTempDir();
  runGit(repo, ['init', '-b', 'main']);
  expect((await readStatus(repo)).current).toBe('main');
});

describe('VS Code git status names a rename\'s source', () => {
  it('in the raw-status fallback, including names Git would quote', async () => {
    if (!canRunGit()) return;
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test']);
    fs.writeFileSync(path.join(repo, 'old name.txt'), 'alpha\nbeta\n');
    fs.writeFileSync(path.join(repo, 'kept.txt'), 'kept\n');
    runGit(repo, ['add', '.']);
    runGit(repo, ['commit', '-m', 'init']);
    runGit(repo, ['mv', 'old name.txt', 'new "name".txt']);
    fs.writeFileSync(path.join(repo, 'kept.txt'), 'kept, edited\n');

    const status = await readStatus(repo);

    expect(status.current).toBe('main');
    expect(status.files).toEqual([
      { path: 'kept.txt', index: ' ', working_dir: 'M' },
      { path: 'new "name".txt', index: 'R', working_dir: ' ', previousPath: 'old name.txt' },
    ]);
  });

  it('through the VS Code Git API', async () => {
    const root = createTempDir();
    const uri = (relativePath) => ({ fsPath: path.join(root, relativePath) });
    useGitApi(root, {
      HEAD: { name: 'main' },
      mergeChanges: [],
      indexChanges: [{ uri: uri('docs/guide.md'), originalUri: uri('docs/readme.md'), renameUri: uri('docs/guide.md'), status: 3 }],
      workingTreeChanges: [
        { uri: uri('docs/guide.md'), originalUri: uri('docs/guide.md'), renameUri: undefined, status: 5 },
        { uri: uri('src/app.ts'), originalUri: uri('src/app.ts'), renameUri: undefined, status: 5 },
      ],
    });

    const status = await readStatus(root);

    expect(status.files).toEqual([
      { path: 'docs/guide.md', index: 'R', working_dir: 'M', previousPath: 'docs/readme.md' },
      { path: 'src/app.ts', index: ' ', working_dir: 'M' },
    ]);
  });

  it.if(path.sep === '/')('through the VS Code Git API, keeping a POSIX backslash and the spaces of a name', async () => {
    const root = createTempDir();
    const change = (relativePath) => {
      const uri = { fsPath: path.join(root, relativePath) };
      return { uri, originalUri: uri, renameUri: undefined, status: 5 };
    };
    useGitApi(root, { HEAD: { name: 'main' }, mergeChanges: [], indexChanges: [], workingTreeChanges: [change('dir\\file.ts'), change('dir/file.ts'), change('note ')] });

    const status = await readStatus(root);

    expect(status.files.map((file) => file.path)).toEqual(['dir\\file.ts', 'dir/file.ts', 'note ']);
  });
});

describe('VS Code git status of a checkout with unfinished work', () => {
  const initRepository = () => {
    const repo = createTempDir();
    runGit(repo, ['init', '-b', 'main']);
    runGit(repo, ['config', 'user.email', 'test@example.com']);
    runGit(repo, ['config', 'user.name', 'Test']);
    return repo;
  };

  it('lists conflicted files through the VS Code Git API as git status does', async () => {
    const root = createTempDir();
    const change = (relativePath, status) => ({ uri: { fsPath: path.join(root, relativePath) }, originalUri: { fsPath: path.join(root, relativePath) }, status });
    useGitApi(root, { HEAD: { name: 'main' }, indexChanges: [], workingTreeChanges: [], mergeChanges: [change('both.txt', 18), change('theirs.txt', 13)] });

    const status = await readStatus(root);

    expect(status.isClean).toBe(false);
    expect(status.files).toEqual([
      { path: 'both.txt', index: 'U', working_dir: 'U' },
      { path: 'theirs.txt', index: 'U', working_dir: 'A' },
    ]);
  });

  it('sees a merge that stopped in a linked worktree, also from its subfolder', async () => {
    if (!canRunGit()) return;
    const repo = initRepository();
    const commit = (directory, text) => {
      fs.mkdirSync(path.join(directory, 'app'), { recursive: true });
      fs.writeFileSync(path.join(directory, 'app/file.txt'), text);
      runGit(directory, ['add', '.']);
      runGit(directory, ['commit', '-m', text.trim()]);
    };
    commit(repo, 'base\n');
    const linked = path.join(createTempDir(), 'linked');
    runGit(repo, ['worktree', 'add', '-b', 'topic', linked]);
    commit(repo, 'ours\n');
    commit(linked, 'theirs\n');
    expect(() => runGit(linked, ['merge', 'main'])).toThrow();

    for (const directory of [linked, path.join(linked, 'app')]) {
      expect((await readStatus(directory)).mergeInProgress?.head).toBe(runGit(repo, ['rev-parse', 'main']).trim().slice(0, 7));
    }
  });
});
