import { afterAll, beforeAll, describe, expect, it, mock, spyOn } from 'bun:test';
import { execFileSync } from 'node:child_process';
import * as fs from 'fs';
import * as os from 'node:os';
import * as path from 'node:path';

const readLimit = 50 * 1024 * 1024;
const readRoutes = ['/api/fs/read', '/api/fs/raw'];
const workspace = { workspaceFolders: [] };
let gitExtension;
let fixtureRoot;
let workspaceRoot;
let secondRoot;

mock.module('vscode', () => ({
  Uri: {
    file: (fsPath) => ({ fsPath }),
  },
  workspace,
  extensions: { getExtension: () => gitExtension },
}));

const { tryHandleLocalFsProxy } = await import('./bridge-localfs-proxy-runtime');

const requestFile = (route, filePath) =>
  tryHandleLocalFsProxy('GET', `${route}?path=${encodeURIComponent(filePath)}`);

const responseText = (response) => Buffer.from(response?.bodyBase64 ?? '', 'base64').toString('utf8');

const expectTooLarge = (response) => {
  expect(response?.status).toBe(413);
  expect(response?.headers['content-type']).toBe('application/json');
  expect(JSON.parse(responseText(response))).toEqual({ error: 'File is too large to read' });
};

describe('bridge local fs proxy', () => {
  beforeAll(async () => {
    fixtureRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'oc-vscode-fs-proxy-'));
    workspaceRoot = path.join(fixtureRoot, 'workspace');
    secondRoot = path.join(fixtureRoot, 'workspace-two');
    await fs.promises.mkdir(workspaceRoot);
    await fs.promises.mkdir(secondRoot);
    workspace.workspaceFolders = [{ uri: { fsPath: workspaceRoot } }, { uri: { fsPath: secondRoot } }];
  });

  afterAll(async () => {
    await fs.promises.rm(fixtureRoot, { recursive: true, force: true });
  });

  it.skipIf(process.platform !== 'win32')('accepts an existing workspace file with different drive-letter casing', async () => {
    const filePath = path.join(workspaceRoot, 'package.json');
    await fs.promises.writeFile(filePath, '{}');
    const drive = filePath[0];
    const otherCase = drive === drive.toUpperCase() ? drive.toLowerCase() : drive.toUpperCase();
    const response = await requestFile('/api/fs/stat', otherCase + filePath.slice(1));

    expect(response?.status).toBe(200);
    expect(JSON.parse(responseText(response)).isFile).toBe(true);
  });

  it('rejects existing files outside the workspace, including a sibling with the same prefix', async () => {
    for (const name of ['workspace-other', 'outside']) {
      const directory = path.join(fixtureRoot, name);
      await fs.promises.mkdir(directory);
      const filePath = path.join(directory, 'package.json');
      await fs.promises.writeFile(filePath, '{}');
      const response = await requestFile('/api/fs/stat', filePath);
      expect(response?.status).toBe(403);
    }
  });

  it('does not forward server-owned Markdown image grant routes to OpenCode', async () => {
    const response = await tryHandleLocalFsProxy('POST', '/api/openchamber/sessions/ses_1/markdown-image-grants');

    expect(response?.status).toBe(501);
    expect(responseText(response)).toContain('not supported in the VS Code runtime');
  });

  it('returns a quiet optional stat miss for missing files', async () => {
    const filePath = path.join(workspaceRoot, 'missing.ts');
    const response = await tryHandleLocalFsProxy('GET', `/api/fs/stat?path=${encodeURIComponent(filePath)}&optional=true`);

    expect(response?.status).toBe(200);
    expect(JSON.parse(responseText(response))).toEqual({ path: filePath, exists: false });
  });

  it('keeps regular stat miss behavior without optional flag', async () => {
    const response = await requestFile('/api/fs/stat', path.join(workspaceRoot, 'missing.ts'));

    expect(response?.status).toBe(404);
  });

  it('does not forward directory availability probes to OpenCode', async () => {
    const response = await tryHandleLocalFsProxy('GET', '/api/fs/directory-stat?path=%2Fmissing-dir');
    expect(response?.status).toBe(501);
  });

  it('finds file names in the session directory and refuses one outside the workspace', async () => {
    const project = path.join(workspaceRoot, 'named');
    await fs.promises.mkdir(path.join(project, 'docs'), { recursive: true });
    await fs.promises.writeFile(path.join(project, 'docs/setup.md'), '# test\n');
    execFileSync('git', ['init', '-q', project]);
    const find = (name, directory = project) => tryHandleLocalFsProxy('GET', `/api/fs/find-by-name?name=${encodeURIComponent(name)}`, directory);

    expect(JSON.parse(responseText(await find('setup.md')))).toEqual({ paths: [path.join(project, 'docs/setup.md')] });
    expect(JSON.parse(responseText(await find('gone.md')))).toEqual({ paths: [] });
    await fs.promises.writeFile(path.join(project, 'docs/later.md'), '# test\n');
    expect(JSON.parse(responseText(await find('later.md')))).toEqual({ paths: [] });
    const live = await tryHandleLocalFsProxy('GET', '/api/fs/find-by-name?name=later.md&live=true', project);
    expect(JSON.parse(responseText(live))).toEqual({ paths: [path.join(project, 'docs/later.md')] });
    expect((await find('../setup.md'))?.status).toBe(400);
    expect((await find('setup.md', fixtureRoot))?.status).toBe(403);
    expect((await find('setup.md', '.'))?.status).toBe(400);
    expect((await tryHandleLocalFsProxy('POST', '/api/fs/find-by-name?name=setup.md', project))?.status).toBe(405);
  });

  it('lists file names with the git VS Code found, and reports a listing that cannot run', async () => {
    const find = (folder) => tryHandleLocalFsProxy('GET', '/api/fs/find-by-name?name=setup.md', path.join(workspaceRoot, folder));
    for (const folder of ['git-off-path', 'vscode-git']) {
      await fs.promises.mkdir(path.join(workspaceRoot, folder));
      await fs.promises.writeFile(path.join(workspaceRoot, folder, 'setup.md'), '# test\n');
      execFileSync('git', ['init', '-q', path.join(workspaceRoot, folder)]);
    }
    const gitPath = Bun.which('git');
    const pathEnv = process.env.PATH;
    process.env.PATH = path.join(fixtureRoot, 'bin-without-git');
    try {
      expect((await find('git-off-path'))?.status).toBe(500);
      gitExtension = { isActive: true, exports: { enabled: true, getAPI: () => ({ git: { path: gitPath } }), onDidChangeEnablement: () => {} } };
      expect(JSON.parse(responseText(await find('vscode-git')))).toEqual({ paths: [path.join(workspaceRoot, 'vscode-git/setup.md')] });
    } finally {
      process.env.PATH = pathEnv;
    }
  });

  it('reads from the active directory when it is the second workspace root', async () => {
    await fs.promises.writeFile(path.join(secondRoot, 'image.png'), 'test');
    const response = await tryHandleLocalFsProxy(
      'GET',
      `/api/fs/raw?path=image.png&directory=${encodeURIComponent(secondRoot)}`,
    );

    expect(response?.status).toBe(200);
    expect(response?.headers['content-type']).toBe('image/png');
    expect(responseText(response)).toBe('test');
  });

  it('refuses oversized reads and reports the full size from stat', async () => {
    const filePath = path.join(workspaceRoot, 'oversized.bin');
    await fs.promises.writeFile(filePath, '');
    await fs.promises.truncate(filePath, readLimit + 1);

    for (const route of readRoutes) {
      expectTooLarge(await requestFile(route, filePath));
    }

    const stat = await requestFile('/api/fs/stat', filePath);
    expect(stat?.status).toBe(200);
    expect(JSON.parse(responseText(stat)).size).toBe(readLimit + 1);
  });

  it.each(readRoutes)('returns the complete file at the limit on %s', async (route) => {
    const filePath = path.join(workspaceRoot, 'at-limit.bin');
    await fs.promises.writeFile(filePath, '');
    await fs.promises.truncate(filePath, readLimit - 3);
    await fs.promises.appendFile(filePath, 'end');

    const response = await requestFile(route, filePath);
    expect(response?.status).toBe(200);
    const body = response?.bodyBase64 ?? '';
    expect(Buffer.byteLength(body, 'base64')).toBe(readLimit);
    expect(Buffer.from(body.slice(-8), 'base64').toString('utf8').endsWith('end')).toBe(true);
  });

  it.each(readRoutes)('refuses a file that grows past the limit after stat on %s', async (route) => {
    const filePath = path.join(workspaceRoot, 'growing.bin');
    await fs.promises.writeFile(filePath, 'test');
    const canonicalPath = await fs.promises.realpath(filePath);
    const stat = fs.promises.stat;
    const growAfterStat = spyOn(fs.promises, 'stat').mockImplementation(async (target, ...args) => {
      const stats = await stat(target, ...args);
      if (target === canonicalPath) {
        await fs.promises.truncate(target, readLimit + 1);
      }
      return stats;
    });
    try {
      expectTooLarge(await requestFile(route, filePath));
    } finally {
      growAfterStat.mockRestore();
    }
  });
});
