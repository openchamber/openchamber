import { beforeEach, describe, expect, mock, test } from 'bun:test';
import type { RuntimeAPIs } from '@/lib/api/types';
import type { FileReadOptions } from '@/lib/api/files-api';
import { FilesystemError } from '@/lib/api/files-errors';
import { setContextActionForwarder } from '@/lib/contextWindow/routing';
import { useUIStore } from '@/stores/useUIStore';
import { createWebAPIs } from '../../../../../../web/src/api/index';
import { openStaticToolFile } from './staticToolDetails';

const directory = '/repo';
const runtime = (statFile?: RuntimeAPIs['files']['statFile']): RuntimeAPIs => {
  const base = createWebAPIs();
  return { ...base, files: { ...base.files, statFile } };
};

const file = (path: string) => ({ path, isFile: true, size: 1 });

beforeEach(() => {
  useUIStore.setState({ isMobile: false, contextPanelByDirectory: {}, contextSurfaceZones: {}, contextEditorTreeVisible: true, contextEditorVisible: true, pendingDirectoryReveal: null, pendingFileFocusPath: null, pendingFileNavigation: null });
});

describe('opening a static tool target', () => {
  test('reveals a relative read directory without creating a file preview or losing an open file', async () => {
    useUIStore.getState().openContextFile(directory, '/repo/a.ts');
    useUIStore.getState().openContextPanelTab(directory, { mode: 'git' });
    useUIStore.setState({ contextEditorTreeVisible: false });
    const calls: unknown[][] = [];
    const stat = mock(async (path: string, options?: FileReadOptions) => {
      calls.push([path, options]);
      throw new FilesystemError('Specified path is not a file', { status: 400 });
    });

    await openStaticToolFile(directory, runtime(stat), null, 'src', 7);

    expect(calls).toEqual([['/repo/src', { directory, allowOutsideWorkspace: false }]]);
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

  test('forwards a directory reveal and its transient cleanup to the detached panel without changing the owner', async () => {
    const calls: Array<[string, readonly unknown[]]> = [];
    setContextActionForwarder((action, args) => {
      calls.push([action, args]);
      return true;
    });
    try {
      await openStaticToolFile(directory, runtime(mock(async (path: string) => ({ path, isFile: false, size: 0 }))), null, 'src');
      useUIStore.getState().setPendingDirectoryReveal(null);

      expect(calls).toEqual([
        ['openContextDirectory', [directory, '/repo/src', { mobile: false }]],
        ['setPendingDirectoryReveal', [null]],
      ]);
      expect(useUIStore.getState().pendingDirectoryReveal).toBeNull();
      expect(useUIStore.getState().contextPanelByDirectory[directory]).toBeUndefined();
    } finally {
      setContextActionForwarder(null);
    }
  });

  test('opens a file at its requested line and keeps offset handling unchanged', async () => {
    const calls: unknown[][] = [];
    const stat = mock(async (path: string, options?: FileReadOptions) => {
      calls.push([path, options]);
      return file(path);
    });

    await openStaticToolFile(directory, runtime(stat), null, 'src/a.ts', 4);

    expect(calls).toEqual([['/repo/src/a.ts', { directory, allowOutsideWorkspace: false }]]);
    expect(useUIStore.getState()).toMatchObject({
      pendingDirectoryReveal: null,
      pendingFileNavigation: { path: '/repo/src/a.ts', line: 4, column: 1 },
    });
  });

  test('reveals a VS Code folder in Explorer instead of calling its file editor', async () => {
    const openFile = mock(async () => {});
    const revealed: string[] = [];
    const revealDirectory = mock(async (path: string) => { revealed.push(path); });
    const base = runtime(mock(async () => Promise.reject({ message: 'Specified path is not a file' })));

    await openStaticToolFile(directory, { ...base, editor: { openFile, revealDirectory, openDiff: async () => {} } }, null, 'src', 7);

    expect(revealed).toEqual(['/repo/src']);
    expect(openFile).not.toHaveBeenCalled();
    expect(useUIStore.getState().pendingDirectoryReveal).toBeNull();
  });

  test('opens the mobile Files browser for a directory after the probe, without a file tab', async () => {
    const openFiles = mock(() => {});
    const stat = mock(async (path: string) => ({ path, isFile: false, size: 0 }));

    await openStaticToolFile(directory, runtime(stat), { openChanges: () => {}, openFiles, openSourceBoard: () => {}, openPlan: () => {}, openSharedPage: () => {} }, 'src');

    expect(openFiles).toHaveBeenCalledTimes(1);
    expect(useUIStore.getState()).toMatchObject({ pendingDirectoryReveal: { directory, path: '/repo/src' }, pendingFileFocusPath: null });
    expect(useUIStore.getState().contextPanelByDirectory[directory]?.tabs.filter((tab) => tab.targetPath) ?? []).toEqual([]);
  });

  test('preserves the prior file-open path when metadata is absent or the file is missing', async () => {
    await openStaticToolFile(directory, runtime(), null, 'old.ts');
    expect(useUIStore.getState().pendingFileFocusPath).toBe('/repo/old.ts');

    const stat = mock(async () => { throw new FilesystemError('File not found', { status: 404 }); });
    await openStaticToolFile(directory, runtime(stat), null, 'missing.ts');
    expect(useUIStore.getState().pendingFileFocusPath).toBe('/repo/missing.ts');
  });

  test('keeps outside file reads available to the editor and never treats them as the workspace tree', async () => {
    const calls: unknown[][] = [];
    const stat = mock(async (path: string, options?: FileReadOptions) => {
      calls.push([path, options]);
      return file(path);
    });
    await openStaticToolFile(directory, runtime(stat), null, '/tmp/a.ts');

    expect(calls).toEqual([['/tmp/a.ts', { directory, allowOutsideWorkspace: true }]]);
    expect(useUIStore.getState().pendingFileFocusPath).toBe('/tmp/a.ts');
  });

  test('a newer click wins when an older target is still being identified', async () => {
    let resolveDirectory!: (result: { path: string; isFile: boolean; size: number }) => void;
    const stat = mock((path: string) => path === '/repo/src'
      ? new Promise<{ path: string; isFile: boolean; size: number }>((resolve) => { resolveDirectory = resolve; })
      : Promise.resolve(file(path)));
    const apis = runtime(stat);
    const old = openStaticToolFile(directory, apis, null, 'src');
    await openStaticToolFile(directory, apis, null, 'new.ts');
    resolveDirectory({ path: '/repo/src', isFile: false, size: 0 });
    await old;

    expect(useUIStore.getState().pendingDirectoryReveal).toBeNull();
    expect(useUIStore.getState().pendingFileFocusPath).toBe('/repo/new.ts');
  });
});
