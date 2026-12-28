import { beforeEach, describe, expect, test } from 'bun:test';
import { FilesystemError } from '@/lib/api/files-errors';
import type { RuntimeAPIs } from '@/lib/api/types';
import { setContextActionForwarder } from '@/lib/contextWindow/routing';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { createWebAPIs } from '../../../../../../web/src/api/index';
import { openStaticToolFile } from './staticToolDetails';

const directory = '/repo';

const runtime = (statFile?: RuntimeAPIs['files']['statFile']): RuntimeAPIs => {
  const base = createWebAPIs();
  return { ...base, files: { ...base.files, statFile } };
};
const statFile = async (path: string) => ({ path, isFile: true, size: 1 });
const statFolder = async () => { throw new FilesystemError('Specified path is not a file', { status: 400 }); };

beforeEach(() => {
  useSessionUIStore.setState({ currentSessionId: null });
  useUIStore.setState({ contextPanelByDirectory: {}, contextEditorTreeVisible: true, pendingDirectoryReveal: null, pendingFileFocusPath: null, pendingFileNavigation: null });
});

describe('opening a static tool target', () => {
  test('reveals a read folder in the Files tree and keeps the open file', async () => {
    useUIStore.getState().openContextFile(directory, '/repo/a.ts');
    useUIStore.getState().openContextPanelTab(directory, { mode: 'git' });
    useUIStore.setState({ contextEditorTreeVisible: false });

    await openStaticToolFile(directory, runtime(statFolder), null, 'src', 7);

    expect(useUIStore.getState()).toMatchObject({
      pendingDirectoryReveal: { directory, path: '/repo/src' },
      pendingFileFocusPath: null,
      pendingFileNavigation: null,
      contextEditorTreeVisible: true,
    });
    const panel = useUIStore.getState().contextPanelByDirectory[directory];
    expect(panel.tabs.filter((tab) => tab.mode === 'file').map((tab) => tab.targetPath)).toEqual(['/repo/a.ts']);
    expect(panel.activeTabId).toBe('file:/repo/a.ts');
  });

  test('names the hidden folder that a read folder is in', async () => {
    const base = runtime(statFolder);
    const listDirectory: RuntimeAPIs['files']['listDirectory'] = async (path, options) => ({
      directory: path,
      entries: (options?.respectGitignore ? path === directory ? ['src', 'node_modules'] : [] : ['src', 'dist', 'assets'])
        .map((name) => ({ name, path: `${path}/${name}`, isDirectory: true })),
    });
    const hiddenFolderOf = async (path: string) => {
      await openStaticToolFile(directory, { ...base, files: { ...base.files, listDirectory } }, null, path);
      return useUIStore.getState().pendingDirectoryReveal?.hiddenFolder;
    };

    expect(await hiddenFolderOf('dist/assets')).toBe('/repo/dist');
    expect(await hiddenFolderOf('node_modules/zod')).toBe('/repo/node_modules');
    expect(await hiddenFolderOf('src')).toBeNull();
    expect(await hiddenFolderOf('.')).toBeNull();
  });

  test('opens a folder outside the project as a file, because the Files lists stay inside it', async () => {
    await openStaticToolFile(directory, runtime(statFolder), null, '/tmp/notes');

    expect(useUIStore.getState()).toMatchObject({ pendingDirectoryReveal: null, pendingFileFocusPath: '/tmp/notes' });
  });

  test('forwards a folder to the detached panel window', async () => {
    const calls: unknown[] = [];
    setContextActionForwarder((action, args) => {
      calls.push([action, args]);
      return true;
    });
    try {
      await openStaticToolFile(directory, runtime(statFolder), null, 'src');
    } finally {
      setContextActionForwarder(null);
    }

    expect(calls).toEqual([['openContextDirectory', [directory, '/repo/src', null]]]);
    expect(useUIStore.getState().pendingDirectoryReveal).toBeNull();
  });

  test('opens a file at its requested line', async () => {
    await openStaticToolFile(directory, runtime(statFile), null, 'src/a.ts', 4);

    expect(useUIStore.getState()).toMatchObject({
      pendingDirectoryReveal: null,
      pendingFileNavigation: { path: '/repo/src/a.ts', line: 4, column: 1 },
    });
  });

  test('opens the path as a file when the stat is unsupported or fails', async () => {
    await openStaticToolFile(directory, runtime(), null, 'old.ts');
    expect(useUIStore.getState().pendingFileFocusPath).toBe('/repo/old.ts');

    await openStaticToolFile(directory, runtime(async () => { throw new FilesystemError('File not found', { status: 404 }); }), null, 'missing.ts');
    expect(useUIStore.getState().pendingFileFocusPath).toBe('/repo/missing.ts');
  });

  test('a newer click wins over a target that is still being checked', async () => {
    let rejectFolder: (error: Error) => void = () => {};
    const older = openStaticToolFile(directory, runtime(() => new Promise((_resolve, reject) => { rejectFolder = reject; })), null, 'src');
    await openStaticToolFile(directory, runtime(statFile), null, 'new.ts');
    rejectFolder(new FilesystemError('Specified path is not a file', { status: 400 }));
    await older;

    expect(useUIStore.getState()).toMatchObject({ pendingDirectoryReveal: null, pendingFileFocusPath: '/repo/new.ts' });
  });

  test('opens nothing when the session changed while the target was checked', async () => {
    await openStaticToolFile(directory, runtime(async (path) => {
      useSessionUIStore.setState({ currentSessionId: 'other' });
      return statFile(path);
    }), null, 'src/a.ts');

    expect(useUIStore.getState()).toMatchObject({ contextPanelByDirectory: {}, pendingFileFocusPath: null });
  });
});
