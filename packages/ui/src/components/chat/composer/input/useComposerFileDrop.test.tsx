import { expect, test } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useComposerFileDrop } from './useComposerFileDrop';

test('a file dropped from Files is mentioned after the selected text instead of replacing it', async () => {
    let draft = '[one.txt] first note';
    const editor = {
        getSelection: () => ({ start: 0, end: draft.length }),
        replaceRange: (from: number, to: number, text: string) => { draft = draft.slice(0, from) + text + draft.slice(to); },
        focus: () => undefined,
    };
    let drop: ReturnType<typeof useComposerFileDrop>['handleDrop'] | undefined;
    const Harness = () => {
        // SAFETY: a drop from Files reads only the members these fakes provide.
        const dependencies: Parameters<typeof useComposerFileDrop>[0] = {
            mentionPaths: {} as never,
            draftText: { confirmedMentionsRef: { current: new Set() }, composerText: { get: () => draft } } as never,
            i18n: {} as never,
            dropState: { dragEnterCountRef: { current: 1 }, setIsDragging: () => undefined } as never,
            editorState: { composerRef: { current: editor }, cursorPosRef: { current: 0 } } as never,
            sessionScope: { currentSessionId: 'session' } as never,
            selection: {} as never,
            editorActions: { clearDropTextSuppression: () => undefined } as never,
            fileIntake: {} as never,
        };
        drop = useComposerFileDrop(dependencies).handleDrop;
        return null;
    };
    renderToStaticMarkup(<Harness />);

    const type = 'application/x-openchamber-file-path';
    const event = {
        preventDefault: () => undefined,
        stopPropagation: () => undefined,
        dataTransfer: { types: [type], files: [], getData: (requested: string) => (requested === type ? 'README.md' : '') },
    };
    // SAFETY: the handler reads only the event members faked above.
    await drop?.(event as never);

    expect(draft).toBe('[one.txt] first note @README.md');
});
