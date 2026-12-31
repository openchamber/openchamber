import { describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { undo } from '@codemirror/commands';
import { EditorView } from '@codemirror/view';
import { ComposerEditor, type ComposerChange, type ComposerEditorHandle, type PendingInput } from '../ComposerEditor';
import { createComposerEditorViewStore, type ComposerEditorViewStore } from '../viewStore';

type EditorDom = {
    browser: Window;
    root: ReturnType<typeof createRoot>;
    host: HTMLDivElement;
    editor: React.RefObject<ComposerEditorHandle | null>;
    changes: ComposerChange[];
    render: (value: string, valueRevision: number, historyRevision?: number) => Promise<void>;
};

const withEditorDom = async (run: (dom: EditorDom) => Promise<void>, viewStore?: ComposerEditorViewStore) => {
    const browser = new Window();
    const globals = {
        window: browser, Window: browser.Window, document: browser.document, navigator: browser.navigator,
        HTMLElement: browser.HTMLElement, Element: browser.Element, Node: browser.Node,
        MutationObserver: browser.MutationObserver, ResizeObserver: browser.ResizeObserver,
        CompositionEvent: browser.CompositionEvent, InputEvent: browser.InputEvent,
        requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
        cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
        getComputedStyle: browser.getComputedStyle.bind(browser), IS_REACT_ACT_ENVIRONMENT: true,
    };
    const descriptors = new Map(Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
    for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const changes: ComposerChange[] = [];
    const editor = React.createRef<ComposerEditorHandle>();
    const languageContext = {
        inputMode: 'normal' as const, knownAgentNames: new Set<string>(), confirmedMentions: new Set<string>(),
        knownSlashNames: new Set<string>(), knownSnippetTriggers: new Set<string>(), attachmentFilenames: [],
    };
    const render = (value: string, valueRevision: number, historyRevision = 0) => act(async () => root.render(
        React.createElement(ComposerEditor, { ref: editor, value, valueRevision, historyRevision, languageContext, viewStore, onChange: (change) => { changes.push(change); } }),
    ));
    try {
        await run({ browser, root, host, editor, changes, render });
    } finally {
        await act(async () => root.unmount());
        viewStore?.view?.destroy();
        browser.close();
        for (const [name, descriptor] of descriptors) {
            if (descriptor) Object.defineProperty(globalThis, name, descriptor);
            else Reflect.deleteProperty(globalThis, name);
        }
    }
};

describe('composer value writeback composition guard (issue #2527)', () => {
    test('holds a value the app sets during composition and writes it once composition ends', () => withEditorDom(async ({ browser, host, changes, render }) => {
        await render('draft', 0);
        await render('draft', 1);
        expect(changes).toEqual([]);
        const content = host.querySelector<HTMLElement>('.cm-content');
        if (!content) throw new Error('Composer not mounted');
        const view = EditorView.findFromDOM(content);
        if (!view) throw new Error('Composer view not found');
        await act(async () => content.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })));
        expect(view.compositionStarted).toBe(true);
        // A render that only echoes an older text keeps its revision.
        await render('stale echo', 1);
        await render('draft\n\nrestored', 2);
        expect(view.state.doc.toString()).toBe('draft');
        expect(changes).toEqual([]);
        await act(async () => view.dispatch({ changes: { from: 5, insert: 'ed' }, userEvent: 'input.type.compose' }));
        const endComposition = () => act(async () => {
            content.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
            await browser.happyDOM.waitUntilComplete();
        });
        await endComposition();
        expect(view.state.doc.toString()).toBe('drafted\n\nrestored');
        expect(changes.at(-1)).toMatchObject({ value: 'drafted\n\nrestored', fromValueProp: true });
        await act(async () => content.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })));
        await render('other draft', 3, 1);
        await act(async () => view.dispatch({ changes: { from: view.state.doc.length, insert: ' typed' }, userEvent: 'input.type.compose' }));
        await endComposition();
        expect(view.state.doc.toString()).toBe('other draft');
        expect(changes.at(-1)).toMatchObject({ value: 'other draft', fromValueProp: true, fromOtherDraft: true });
        await act(async () => { undo(view); });
        expect(view.state.doc.toString()).toBe('other draft');
        await render('replacement', 4, 1);
        expect(view.state.doc.toString()).toBe('replacement');
        expect(changes.at(-1)).toMatchObject({ value: 'replacement', fromValueProp: true, fromOtherDraft: false });
    }));

    test('another draft write followed by a same-draft write keeps the held switch marked', () => withEditorDom(async ({ browser, host, changes, render }) => {
        await render('draft', 0);
        const content = host.querySelector<HTMLElement>('.cm-content');
        if (!content) throw new Error('Composer not mounted');
        await act(async () => content.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })));
        await render('other draft', 1, 1);
        await render('other draft updated', 2, 1);
        await act(async () => {
            content.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
            await browser.happyDOM.waitUntilComplete();
        });
        expect(changes.at(-1)).toMatchObject({
            value: 'other draft updated',
            fromValueProp: true,
            fromOtherDraft: true,
        });
    }));

    test('a Send waiting for the editor to read pending input waits for the frame that reads it, not early layout reads', () => withEditorDom(async ({ browser, host, editor, render }) => {
        await render('draft', 0);
        const content = host.querySelector<HTMLElement>('.cm-content');
        const view = content && EditorView.findFromDOM(content);
        if (!content || !view) throw new Error('Composer not mounted');
        // CodeMirror reads some DOM changes a frame late on purpose, such as WebKit's composition deletion: its
        // DOMObserver holds the read while delayedFlush keeps a frame id and reads in that frame.
        const observer = 'observer' in view ? view.observer : null;
        if (!(observer instanceof Object) || !('flushSoon' in observer) || !(observer.flushSoon instanceof Function)) {
            throw new Error('CodeMirror no longer holds a DOM read with flushSoon');
        }
        observer.flushSoon();
        content.querySelector('.cm-line')!.textContent = 'draft!';
        content.dispatchEvent(new InputEvent('input', { bubbles: true }));
        let input: PendingInput | null = null;
        void editor.current?.waitForPendingInput().then((value) => { input = value; });
        const microtasks = async () => { for (let tick = 0; tick < 5; tick += 1) await Promise.resolve(); };
        view.coordsAtPos(0);
        await microtasks();
        view.coordsAtPos(0);
        await microtasks();
        expect(input).toBeNull();
        expect(view.state.doc.toString()).toBe('draft');
        await act(async () => browser.happyDOM.waitUntilComplete());
        expect(input).toBe('read');
        expect(view.state.doc.toString()).toBe('draft!');
    }));

    test('a Send waiting for pending input also waits for a read CodeMirror holds for a composition end that comes after it', () => withEditorDom(async ({ browser, host, editor, render }) => {
        await render('draft', 0);
        const content = host.querySelector<HTMLElement>('.cm-content');
        const view = content && EditorView.findFromDOM(content);
        if (!content || !view) throw new Error('Composer not mounted');
        const observer = 'observer' in view ? view.observer : null;
        if (!(observer instanceof Object) || !('flushSoon' in observer) || !(observer.flushSoon instanceof Function)) {
            throw new Error('CodeMirror no longer holds a DOM read with flushSoon');
        }
        content.dispatchEvent(new InputEvent('input', { bubbles: true }));
        let docWhenRead: string | null = null;
        void editor.current?.waitForPendingInput().then(() => { docWhenRead = view.state.doc.toString(); });
        // Android Chrome's composition end arrives after the tap, and CodeMirror holds its read for a frame.
        observer.flushSoon();
        content.querySelector('.cm-line')!.textContent = 'draft!';
        content.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
        await act(async () => browser.happyDOM.waitUntilComplete());
        expect(docWhenRead).toBe('draft!');
    }));

    // Leaving the chat unmounts the composer and destroys the view it kept before the view's next measure.
    const keptViews = createComposerEditorViewStore();
    test('a Send waiting for the editor to read pending input stops when a kept editor goes away first', () => withEditorDom(async ({ browser, root, host, editor, render }) => {
        await render('draft', 0);
        await act(async () => root.render(null));
        await render('draft', 0);
        let input: PendingInput | null = null;
        act(() => {
            host.querySelector<HTMLElement>('.cm-content')?.dispatchEvent(new InputEvent('input', { bubbles: true }));
            void editor.current?.waitForPendingInput().then((value) => { input = value; });
            root.render(null);
        });
        keptViews.view?.destroy();
        await browser.happyDOM.waitUntilComplete();
        expect(input).toBe('gone');
    }, keptViews));
});
