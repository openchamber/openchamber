import { afterEach, expect, test } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { toProjectRelativeMentionPath } from '../attachments/filePaths';
import { useComposerFileDrop } from './useComposerFileDrop';

type Drop = ReturnType<typeof useComposerFileDrop>['handleDrop'];

const renderDrop = (draft: string) => {
    const attached: string[] = [];
    const state = { draft, attached };
    const editor = {
        getSelection: () => ({ start: 0, end: state.draft.length }),
        replaceRange: (from: number, to: number, text: string) => { state.draft = state.draft.slice(0, from) + text + state.draft.slice(to); },
        focus: () => undefined,
    };
    let drop: Drop | undefined;
    const Harness = () => {
        // SAFETY: a drop reads only the members these fakes provide.
        const dependencies: Parameters<typeof useComposerFileDrop>[0] = {
            mentionPaths: { toMentionPath: (path: string) => toProjectRelativeMentionPath(path, '/Users/me/project') } as never,
            draftText: { confirmedMentionsRef: { current: new Set() }, composerText: { get: () => state.draft } } as never,
            i18n: {} as never,
            dropState: { dragEnterCountRef: { current: 1 }, setIsDragging: () => undefined } as never,
            editorState: { composerRef: { current: editor }, cursorPosRef: { current: 0 } } as never,
            sessionScope: { currentSessionId: 'session' } as never,
            selection: {} as never,
            editorActions: { clearDropTextSuppression: () => undefined } as never,
            fileIntake: { attachFilesWithCitation: async (files: File[]) => { state.attached.push(...files.map((file) => file.name)); } } as never,
        };
        drop = useComposerFileDrop(dependencies).handleDrop;
        return null;
    };
    renderToStaticMarkup(<Harness />);
    type DropDataTransfer = {
        types?: readonly string[];
        files?: File[];
        items?: readonly unknown[];
        getData: (format: string) => string;
    };
    const dropData = async (dataTransfer: DropDataTransfer) => {
        // SAFETY: the handler reads only the event members faked here.
        await drop?.({ preventDefault: () => undefined, stopPropagation: () => undefined, dataTransfer } as never);
    };
    return { state, dropData };
};

const finderDrop = (...paths: string[]) => {
    const items = paths.map((path) => {
        const file = new File([], path.replace(/\/$/, '').split('/').pop() ?? '');
        return { path: path.replace(/\/$/, ''), file, kind: 'file', getAsFile: () => file, webkitGetAsEntry: () => ({ isDirectory: path.endsWith('/') }) };
    });
    return { items, dataTransfer: { types: ['Files'], files: items.map((item) => item.file), items, getData: () => '' } };
};

const shell: { window?: unknown } = globalThis;
const originalWindow = shell.window;
afterEach(() => { shell.window = originalWindow; });

const openInDesktopShell = (items: Array<{ path: string; file: File }>) => {
    shell.window = {
        location: { origin: 'http://127.0.0.1:3000', hostname: '127.0.0.1' },
        __OPENCHAMBER_LOCAL_ORIGIN__: 'http://127.0.0.1:3000',
        __OPENCHAMBER_ELECTRON__: { runtime: 'electron' },
        __OPENCHAMBER_DESKTOP__: {
            invoke: async () => null,
            pathForFile: (file: File) => items.find((item) => item.file === file)?.path ?? '',
        },
    };
};

test('a file dropped from Files is mentioned after the selected text instead of replacing it', async () => {
    const { state, dropData } = renderDrop('[one.txt] first note');
    const type = 'application/x-openchamber-file-path';
    await dropData({ types: [type], files: [], getData: (requested: string) => (requested === type ? 'README.md' : '') });

    expect(state.draft).toBe('[one.txt] first note @README.md');
});

test('folders dropped on the desktop app are mentioned by path and the files beside them are attached', async () => {
    const { state, dropData } = renderDrop('look at');
    const { items, dataTransfer } = finderDrop('/Users/me/My Photos/', '/Users/me/project/src/', '/Users/me/notes.txt');
    openInDesktopShell(items);
    await dropData(dataTransfer);

    expect(state).toEqual({ draft: 'look at @/Users/me/My Photos @src', attached: ['notes.txt'] });
});

test('a dropped folder without a native path still reaches the attach error', async () => {
    const { state, dropData } = renderDrop('look at');
    await dropData(finderDrop('/Users/me/Photos/').dataTransfer);

    expect(state).toEqual({ draft: 'look at', attached: ['Photos'] });
});
