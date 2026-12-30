import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { undo } from '@codemirror/commands';
import { EditorView } from '@codemirror/view';
import { ComposerEditor, type ComposerChange, type ComposerEditorHandle } from '../ComposerEditor';
import { useComposerLargePasteState } from '../../input/useComposerLargePasteState';
import { useComposerPaste } from '../../input/useComposerPaste';
import { createComposerText } from '../../state/composerText';
import { PastedSessionIds, type PastedSessionIdRange } from '../../pastedSessionIds';
import type { ComposerLanguageContext } from '../../language/tokenize';
import type { LargeTextPasteBehavior } from '@/stores/useUIStore';

const languageContext: ComposerLanguageContext = {
    inputMode: 'normal', knownAgentNames: new Set(), confirmedMentions: new Set(),
    knownSlashNames: new Set(), knownSnippetTriggers: new Set(), attachmentFilenames: [],
};

type Offer = { resolve: (action: 'attach' | 'inline', explicit: boolean, typedText?: string) => void };

// The real editor and the real paste hook; only the app around them (session store, attachments) is replaced.
describe('rich paste in a mounted composer', () => {
    let browser: Window;
    let root: Root;
    let host: HTMLDivElement;
    let descriptors: Map<string, PropertyDescriptor | undefined>;
    let behavior: LargeTextPasteBehavior;
    let changes: ComposerChange[];
    let landedIds: PastedSessionIdRange[];
    let mentionSuppressions: number;
    let mode: 'normal' | 'shell';
    let attached: File[];
    let pagePins: Array<string | undefined>;
    let offer: Offer | null;
    // The editor's own paste handler prevents the event too, so read it right after the hook ran.
    let hookPrevented: boolean;
    let paste: ((event: ClipboardEvent) => Promise<void>) | undefined;
    const editor = React.createRef<ComposerEditorHandle>();

    function Harness() {
        const text = React.useMemo(() => createComposerText('before  after'), []);
        const state = useComposerLargePasteState();
        const [pastedSessionIds] = React.useState(() => new PastedSessionIds());
        offer = state.largeTextPasteOffer;
        const scope = 'draft';
        const read = () => (editor.current
            ? { value: editor.current.getValue(), selection: editor.current.getSelection(), scope }
            : null);
        const hook = useComposerPaste({
            sessionScope: {
                inputMode: 'normal', isBtwActive: false, currentSessionId: 'test-session', newSessionDraftOpen: false,
                addAttachedFile: async (file) => { attached.push(file); return true; },
            },
            language: { sessionLinkOrigins: [], resolveSessionLinks: async () => {}, readPastedReferenceLinks: async () => {}, pastedSessionIds },
            editorState: { composerRef: editor },
            draftText: { composerText: text, setMessage: (next) => text.set(next) },
            largePasteState: state,
            attachmentWork: { pendingPastedAttachmentFilenamesRef: { current: new Set<string>() } },
            i18n: { t: (key: string) => key },
            referenceDrafts: { receivedPageBases: ['https://share.test'] },
            editorActions: {
                attachShareLink(link) { pagePins.push(link.pin); },
                updateAutocompleteState() {},
                markFileMentionPasteSuppression() { mentionSuppressions++; },
                insertTextAtSelection: (inserted: string) => editor.current?.insertText(inserted),
            },
            preferences: { largeTextPasteBehavior: behavior },
            largePasteScope: { readLargeTextPasteSnapshot: read },
            fileIntake: { attachFilesWithCitation: async () => {} },
            mobileShell: { mobileShell: {
                expanded: false, focused: false, overlayHostBusy: false, dictationActive: false,
                expand() {}, onDictationActiveChange() {}, holdSend() {}, holdDictationSend() {}, onEditorFocus() {}, onEditorBlur() {},
                skipNextOverlayCloseRestore() {}, cancelOverlayCloseRestore() {},
            } },
        });
        paste = hook.handlePaste;
        return (
            <form>
                <ComposerEditor ref={editor} value="before  after" languageContext={languageContext}
                    onKeyDown={(event) => { state.largeTextPasteGesture.keyDown(event); return false; }}
                    onKeyUp={(event) => state.largeTextPasteGesture.keyUp(event)}
                    onSelectionChange={() => state.largeTextPasteGesture.invalidate()}
                    onChange={(change) => {
                        changes.push(change);
                        if (change.value.startsWith('!')) mode = 'shell';
                        const landed = pastedSessionIds.applyChange(change);
                        if (landed) landedIds.push(landed);
                        if (behavior === 'inline-double-paste') state.largeTextPasteGesture.change({ ...change, scope });
                    }}
                    onPaste={(event) => { void paste?.(event); hookPrevented = event.defaultPrevented; }}
                />
            </form>
        );
    }

    beforeEach(async () => {
        browser = new Window({ url: 'http://localhost' });
        const globals = {
            window: browser, Window: browser.Window, document: browser.document, navigator: browser.navigator,
            HTMLElement: browser.HTMLElement, Element: browser.Element, Node: browser.Node,
            MutationObserver: browser.MutationObserver, ResizeObserver: browser.ResizeObserver,
            Event: browser.Event, CustomEvent: browser.CustomEvent, DOMParser: browser.DOMParser, File: browser.File,
            requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
            cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
            getComputedStyle: browser.getComputedStyle.bind(browser), IS_REACT_ACT_ENVIRONMENT: true,
        };
        descriptors = new Map(Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
        for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
        host = document.createElement('div'); document.body.append(host); root = createRoot(host);
        behavior = 'inline'; changes = []; hookPrevented = false; landedIds = []; mentionSuppressions = 0; mode = 'normal'; attached = []; offer = null; pagePins = [];
        await act(async () => root.render(<Harness />));
        await act(async () => { editor.current?.focus(); editor.current?.setSelection(7); });
        changes = [];
    });

    afterEach(async () => {
        await act(async () => root.unmount()); browser.close();
        for (const [name, descriptor] of descriptors) {
            if (descriptor) Object.defineProperty(globalThis, name, descriptor);
            else Reflect.deleteProperty(globalThis, name);
        }
    });

    async function pasteFlavours(flavours: Record<string, string>, keyboard = false) {
        const content = browser.document.querySelector('.cm-content');
        if (!content) throw new Error('Composer not mounted');
        const clipboardData = new browser.DataTransfer();
        for (const [type, data] of Object.entries(flavours)) clipboardData.setData(type, data);
        const event = new browser.ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true });
        hookPrevented = false;
        await act(async () => {
            if (keyboard) content.dispatchEvent(new browser.KeyboardEvent('keydown', { key: 'v', code: 'KeyV', metaKey: true, bubbles: true, cancelable: true }));
            content.dispatchEvent(event);
            if (keyboard) content.dispatchEvent(new browser.KeyboardEvent('keyup', { key: 'v', code: 'KeyV', bubbles: true }));
        });
    }

    const rows = Array.from({ length: 30 }, (_, i) => `<p><b>row ${i}</b></p>`).join('');
    const rowsPlain = Array.from({ length: 30 }, (_, i) => `row ${i}`).join('\n');
    const rowsMarkdown = Array.from({ length: 30 }, (_, i) => `**row ${i}**`).join('\n\n');

    test('a rich paste is one paste edit and one undo step', async () => {
        await pasteFlavours({ 'text/plain': 'bold word', 'text/html': '<p><b>bold</b> word</p>' });
        expect(hookPrevented).toBe(true);
        expect(editor.current?.getValue()).toBe('before **bold** word after');
        expect(changes).toHaveLength(1);
        expect(changes[0]).toMatchObject({ fromPaste: true, insertedText: '**bold** word' });
        await act(async () => { undo(EditorView.findFromDOM(host.querySelector<HTMLElement>('.cm-editor')!)!); });
        expect(editor.current?.getValue()).toBe('before  after');
    });

    test('a pasted session id still becomes a chip, and an @ still suppresses mention completion', async () => {
        await pasteFlavours({ 'text/plain': 'something else', 'text/markdown': 'ses_abc123' });
        expect(editor.current?.getValue()).toBe('before ses_abc123 after');
        expect(landedIds.map((range) => range.sessionId)).toEqual(['ses_abc123']);
        await pasteFlavours({ 'text/plain': 'mail me @home', 'text/html': '<p>mail <b>me</b> @home</p>' });
        expect(mentionSuppressions).toBe(1);
        expect(changes.at(-1)).toMatchObject({ fromPaste: true });
    });

    test('a plain-text-only paste is left to the editor, as before', async () => {
        await pasteFlavours({ 'text/plain': 'just text' });
        expect(hookPrevented).toBe(false);
        expect(editor.current?.getValue()).toBe('before just text after');
        expect(changes[0]?.fromPaste).toBe(true);
    });

    test('OpenChamber\'s own marked copy pastes as its text/plain', async () => {
        await pasteFlavours({ 'text/plain': '**kept** source', 'text/html': '<span data-openchamber-copy=""><strong>kept</strong> source</span>' });
        expect(hookPrevented).toBe(false);
        expect(editor.current?.getValue()).toBe('before **kept** source after');
    });

    test('a second paste of a large rich paste attaches the Markdown as pasted-context-1.txt', async () => {
        behavior = 'inline-double-paste';
        await act(async () => root.render(<Harness />));
        const flavours = { 'text/plain': rowsPlain, 'text/html': rows };
        await pasteFlavours(flavours, true);
        expect(editor.current?.getValue()).toBe(`before ${rowsMarkdown} after`);
        expect(changes.at(-1)?.fromPaste).toBe(true);
        await pasteFlavours(flavours, true);
        expect(attached.map((file) => file.name)).toEqual(['pasted-context-1.txt']);
        expect(await attached[0]?.text()).toBe(rowsMarkdown);
        expect(editor.current?.getValue()).toBe('before [pasted-context-1.txt] after');
    });

    test('a large rich paste goes through the offer and keeps the Markdown either way', async () => {
        behavior = 'ask';
        await act(async () => root.render(<Harness />));
        await pasteFlavours({ 'text/plain': rowsPlain, 'text/html': rows });
        expect(hookPrevented).toBe(true);
        expect(offer).not.toBeNull();
        await act(async () => offer?.resolve('attach', true));
        expect(await attached[0]?.text()).toBe(rowsMarkdown);
        expect(editor.current?.getValue()).toBe('before [pasted-context-1.txt] after');
        await pasteFlavours({ 'text/plain': rowsPlain, 'text/html': rows });
        await act(async () => offer?.resolve('inline', true));
        expect(editor.current?.getValue()).toContain(rowsMarkdown);
    });
    const shareLink = `https://share.test/p/${'A'.repeat(22)}`;
    const shareKey = `#${'B'.repeat(43)}`;
    const rowsWithShare = `${rows}<p>Page: <a href="${shareLink}${shareKey}">Shared page</a></p><p><a href="https://other.test/p/${'A'.repeat(22)}${shareKey}">Elsewhere</a></p>`;

    test('only the page receives a pasted PIN, including when replacing a selection and undoing', async () => {
        await act(async () => { editor.current?.setSelection(0, 6); });
        await pasteFlavours({ 'text/plain': `${shareLink}${shareKey}\nPIN: 012345` });
        expect(pagePins).toEqual(['012345']);
        expect(editor.current?.getValue()).toContain(shareLink);
        await act(async () => { undo(EditorView.findFromDOM(host.querySelector<HTMLElement>('.cm-editor')!)!); });
        expect(editor.current?.getValue()).toBe('before  after');
        for (const change of changes) {
            expect(change.value).not.toContain(shareKey);
            expect(change.value).not.toContain('012345');
        }
    });

    test('a pasted share key stays out of attachments and inline text', async () => {
        behavior = 'attach';
        await act(async () => root.render(<Harness />));
        await pasteFlavours({ 'text/plain': `${rowsPlain}\nPage: Shared page\nElsewhere`, 'text/html': rowsWithShare });
        const rich = await attached[0]?.text();
        expect(rich).toContain(`Page: ${shareLink}\n`);
        expect(rich).toContain(`[Elsewhere](https://other.test/p/${'A'.repeat(22)})`);
        expect(rich).not.toContain(shareKey);
        const plainLines = `${Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n')}\nsee ${shareLink}${shareKey}`;
        await pasteFlavours({ 'text/plain': plainLines });
        expect(await attached[1]?.text()).not.toContain(shareKey);
        expect(await attached[1]?.text()).toContain(shareLink);
        behavior = 'inline';
        await act(async () => root.render(<Harness />));
        await pasteFlavours({ 'text/plain': 'See the page now', 'text/html': `<p>See <a href="${shareLink}${shareKey}">the page</a> <b>now</b></p>` });
        expect(editor.current?.getValue()).toContain(`See ${shareLink}`);
        expect(editor.current?.getValue()).not.toContain(shareKey);
    });

    test('a double paste of a large rich paste attaches it without the share key', async () => {
        behavior = 'inline-double-paste';
        await act(async () => root.render(<Harness />));
        const flavours = { 'text/plain': `${rowsPlain}\nPage: Shared page\nElsewhere`, 'text/html': rowsWithShare };
        await pasteFlavours(flavours, true);
        await pasteFlavours(flavours, true);
        expect(attached).toHaveLength(1);
        expect(await attached[0]?.text()).not.toContain(shareKey);
    });

    test('a labelled share link alone on an HTML-only clipboard pastes the bare link', async () => {
        await pasteFlavours({ 'text/html': `<a href="${shareLink}${shareKey}">Shared page</a>` });
        expect(hookPrevented).toBe(true);
        expect(editor.current?.getValue()).toBe(`before ${shareLink} after`);
    });

    test('a rich paste that would start with ! never moves the draft into shell mode, a plain one still does', async () => {
        const clipboard = { 'text/plain': ' !note bold', 'text/html': '<p> !note <b>bold</b></p>' };
        await act(async () => { editor.current?.setSelection(0); });
        await pasteFlavours(clipboard);
        expect(hookPrevented).toBe(false);
        expect(editor.current?.getValue()).toBe(' !note boldbefore  after');
        expect(mode).toBe('normal');
        await act(async () => { editor.current?.selectAll(); });
        await pasteFlavours({ 'text/plain': '!note bold' });
        expect(mode).toBe('shell');
    });

    test('a shell command copied with formatting keeps its exact plain text, partly or wholly bold', async () => {
        for (const html of ['<p>!echo <b>hello</b> world</p>', '<p><b>!echo hello world</b></p>']) {
            await act(async () => { editor.current?.selectAll(); });
            mode = 'normal';
            await pasteFlavours({ 'text/plain': '!echo hello world', 'text/html': html });
            expect(hookPrevented).toBe(false);
            expect(editor.current?.getValue()).toBe('!echo hello world');
            expect(mode).toBe('shell');
        }
    });

    test('a large rich paste placed inline from the offer keeps the plain text when the rich text would start with !', async () => {
        behavior = 'ask';
        await act(async () => root.render(<Harness />));
        await act(async () => { editor.current?.setSelection(0); });
        const html = `<p> !note <b>bold</b></p>${rows}`;
        const plain = ` !note bold\n${rowsPlain}`;
        await pasteFlavours({ 'text/plain': plain, 'text/html': html });
        await act(async () => offer?.resolve('inline', true));
        expect(editor.current?.getValue().startsWith(' !note bold')).toBe(true);
        expect(mode).toBe('normal');
    });
});
