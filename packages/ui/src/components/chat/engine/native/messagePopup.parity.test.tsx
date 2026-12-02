import { afterAll, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import type { FilePart, ToolPart } from '@/lib/opencode/model';
import { afterDelay } from '@/lib/timing/afterDelay';
import { installDom } from './testing/dom';

const dom = installDom();
const { ParityHarness, parityHtml } = await import('./testing/parity');
const { default: ChatMessage } = await import('../../ChatMessage');
const { createNativeUserMessage } = await import('./user/userMessage');
const { createNativeAssistantMessage } = await import('./assistant/assistantMessage');
const { TurnPagesView } = await import('./rows/turnPages');
const { ShownPartCard } = await import('../../message/parts/ShownToolCard');
const { writeExpandedToolsCache } = await import('../../message/expandedToolsCache');
const { useUIStore } = await import('@/stores/useUIStore');
const { loadMarkdownRendererModule } = await import('../../markdownRendererLoader');
await loadMarkdownRendererModule();
await import('../../message/ToolOutputDialog');

afterAll(() => dom.restore());

const sessionID = 'popup-parity';
const time = { created: 1_700_000_000_000, completed: 1_700_000_001_000 };
const image: FilePart = { sessionID, messageID: 'prompt', id: 'image', type: 'file', filename: 'preview.png', mime: 'image/png', url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jGfQAAAAASUVORK5CYII=' };
const pdf: FilePart = { ...image, messageID: 'answer', filename: 'report.pdf', mime: 'application/pdf', url: 'data:application/pdf;base64,AA==' };

function button(root: ParentNode, selector: string) {
    const node = root.querySelector(selector);
    if (!(node instanceof HTMLButtonElement)) throw new Error(`Missing button: ${selector}`);
    return node;
}

const imageClose = 'button[aria-label="Close image preview"]';
const dialogClose = '[data-slot="dialog-close"]';
const finishExit = () => act(async () => { await new Promise<void>((resolve) => { afterDelay(200, resolve); }); });

function previewHtml(close: string) {
    const popup = button(document, close).closest(close === imageClose ? '.fixed.inset-0' : '[data-slot="dialog-layer"]');
    if (!popup) throw new Error('Missing preview');
    const container = document.createElement('div');
    container.append(popup.cloneNode(true));
    const frame = container.querySelector('iframe');
    if (frame) {
        expect(frame.getAttribute('src')?.startsWith('blob:')).toBe(true);
        frame.setAttribute('src', 'blob:preview');
    }
    return parityHtml(container);
}

for (const path of ['user tile', 'user citation', 'assistant attachment', 'expanded tool attachment']) {
    test(`${path} opens the same preview as ChatMessage and holds the native row until close`, async () => {
        const harness = new ParityHarness(sessionID);
        const user = path.startsWith('user');
        const inTool = path === 'expanded tool attachment';
        const messageID = inTool ? 'tool-answer' : pdf.messageID;
        const tool: ToolPart = { sessionID, messageID, id: 'tool', callID: 'call', type: 'tool', tool: 'parity_preview',
            state: { status: 'completed', input: {}, output: 'Done', attachments: [image], time: { start: time.created, end: time.completed } } };
        const prompt = { message: { info: { id: image.messageID, sessionID, role: 'user' as const, time }, parts: [image,
            { type: 'text' as const, id: 'text', sessionID, messageID: image.messageID, text: 'See [preview.png].' },
        ] } };
        const answer = { message: { info: { id: messageID, sessionID, role: 'assistant' as const, time, agent: 'build', providerID: 'test', modelID: 'test', finish: 'stop' as const },
            parts: inTool ? [tool] : [pdf] } };
        if (inTool) writeExpandedToolsCache(messageID, new Set([tool.id]));
        const trigger = path === 'user citation' ? 'button[data-attachment-open="preview.png"]' : user || inTool
            ? 'button[aria-label="preview.png"]' : 'button:has(p)';
        const close = user || inTool ? imageClose : dialogClose;
        const { isImagePreviewOpen, userMessageRenderingMode } = useUIStore.getState();
        const setPreview = spyOn(useUIStore.getState(), 'setImagePreviewOpen');
        let dispose: (() => void) | undefined;
        try {
            useUIStore.setState({ userMessageRenderingMode: 'plain', isImagePreviewOpen: false });
            const context = await harness.render(<ChatMessage {...(user ? prompt : answer)} />);
            const view = user ? createNativeUserMessage(prompt, context) : createNativeAssistantMessage(answer, context);
            dispose = view.dispose;
            await harness.commit(() => harness.native.append(view.element));
            expect(harness.nativeHtml()).toBe(harness.oracleHtml());
            const oracle = document.querySelector('[data-parity-oracle]');
            if (!oracle) throw new Error('Missing React message');

            let held = 0;
            let released = 0;
            harness.hub.setRowHolder((anchor) => {
                expect(view.element.contains(anchor)).toBe(true);
                held += 1;
                return () => { released += 1; };
            });
            const idleIslands = harness.hub.getSnapshot().length;
            expect(harness.hub.getOverlaySnapshot()).toHaveLength(0);

            await act(async () => button(oracle, trigger).click());
            const expected = previewHtml(close);
            await act(async () => button(document, close).click());
            await finishExit();
            expect(setPreview.mock.calls).toEqual([[true], [false]]);
            const nativeCalls = () => setPreview.mock.calls.slice(2);

            const opener = button(harness.native, trigger);
            await act(async () => opener.click());
            expect(nativeCalls()).toEqual([[true]]);
            expect(harness.hub.getOverlaySnapshot()).toHaveLength(1);
            expect(harness.hub.getSnapshot()).toHaveLength(idleIslands);
            expect(held).toBe(1);
            expect(released).toBe(0);
            expect(previewHtml(close)).toBe(expected);

            await act(async () => { const dismiss = button(document, close); dismiss.focus(); dismiss.click(); });
            expect(nativeCalls()).toEqual([[true], [false]]);
            await finishExit();
            expect(released).toBe(1);
            expect(harness.hub.getOverlaySnapshot()).toHaveLength(0);
            expect(document.querySelector(close)).toBeNull();
            expect(document.activeElement === opener).toBe(true);

            await act(async () => opener.click());
            await harness.commit(dispose);
            dispose = undefined;
            expect(nativeCalls()).toEqual([[true], [false], [true], [false]]);
            expect(harness.hub.getOverlaySnapshot()).toHaveLength(0);
            expect(released).toBe(2);
        } finally {
            await harness.commit(dispose);
            setPreview.mockRestore();
            await harness.dispose();
            useUIStore.setState({ isImagePreviewOpen, userMessageRenderingMode });
            if (inTool) writeExpandedToolsCache(messageID, new Set());
        }
    });
}

test('a hoisted generated image uses the row overlay without changing the card or gallery', async () => {
    const harness = new ParityHarness(sessionID);
    const pages = new TurnPagesView();
    const part: ToolPart = {
        type: 'tool', tool: 'openchamber_image', id: 'generated', callID: 'generated', sessionID, messageID: 'shown',
        state: { status: 'completed', input: {}, time: { start: time.created, end: time.completed },
            output: JSON.stringify({ ok: true, action: 'image.generate', data: { images: [{ path: image.url }] } }) },
    };
    const openImage = async (root: Element) => {
        const img = root.querySelector('img');
        if (!img) throw new Error(`Missing generated image: ${root.innerHTML}`);
        Object.defineProperties(img, { naturalWidth: { value: 100 }, naturalHeight: { value: 100 } });
        await act(async () => img.dispatchEvent(new Event('load')));
        const opener = button(root, 'button[data-oc-media-gallery]');
        await act(async () => opener.click());
        return opener;
    };
    const observer = window.IntersectionObserver;
    Object.defineProperty(window, 'IntersectionObserver', { configurable: true, value: undefined });
    try {
        useUIStore.setState({ isImagePreviewOpen: false });
        const context = await harness.render(<div className="chat-message-column"><ShownPartCard part={part} /></div>);
        await harness.commit(() => {
            pages.update({ pages: [part], shownPartStreamPhase: () => 'completed' }, context);
            harness.native.append(pages.element);
        });
        expect(harness.nativeHtml()).toBe(harness.oracleHtml());
        const holds: HTMLElement[] = [];
        let released = 0;
        harness.hub.setRowHolder((anchor) => {
            holds.push(anchor);
            return () => { released += 1; };
        });
        const oracle = document.querySelector('[data-parity-oracle]');
        if (!oracle) throw new Error('Missing React card');
        await openImage(oracle);
        const expected = previewHtml(imageClose);
        await act(async () => button(document, imageClose).click());
        const opener = await openImage(harness.native);
        expect(harness.hub.getOverlaySnapshot()).toHaveLength(1);
        expect(holds.length === 1 && holds[0] === pages.element).toBe(true);
        expect(previewHtml(imageClose)).toBe(expected);
        await act(async () => { const dismiss = button(document, imageClose); dismiss.focus(); dismiss.click(); });
        await finishExit();
        expect(harness.hub.getOverlaySnapshot()).toHaveLength(0);
        expect(released).toBe(1);
        expect(document.activeElement === opener).toBe(true);
    } finally {
        await harness.commit(() => pages.dispose());
        await harness.dispose();
        Object.defineProperty(window, 'IntersectionObserver', { configurable: true, value: observer });
        useUIStore.setState({ isImagePreviewOpen: false });
    }
});
