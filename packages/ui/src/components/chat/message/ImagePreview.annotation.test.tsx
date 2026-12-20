import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { installDom } from '../engine/native/testing/dom';

const dom = installDom();
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { closeAllBackLayers, closeTopmostBackLayer } = await import('@/lib/mobileBackLayers');
const { useInputStore } = await import('@/sync/input-store');
const { default: ToolOutputDialog } = await import('./ToolOutputDialog');

const badge = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jGfQAAAAASUVORK5CYII=';
const draft = { runtimeKey: 'test', directory: '/project', sessionId: 'annotated' };
const input = useInputStore.getState();
const measure = HTMLElement.prototype.getBoundingClientRect;
const reads: Array<() => void> = [];
const restores: Array<() => void> = [];
let root: Root;
let host: HTMLElement;
let closes = 0;

const find = <T extends Element = HTMLElement>(selector: string): T => {
    const element = document.querySelector<T>(selector);
    if (!element) throw new Error(`Missing ${selector}`);
    return element;
};
const button = (text: string) => {
    const match = [...document.querySelectorAll('button')].find((item) => item.textContent === text);
    if (!match) throw new Error(`Missing ${text}`);
    return match;
};
const click = (element: HTMLElement) => act(async () => { element.click(); });

function Viewer({ phone, url }: { phone: boolean; url: string }) {
    const [open, setOpen] = React.useState(true);
    const image = React.useMemo(() => ({ url, filename: 'shot.png' }), [url]);
    const change = (next: boolean) => { closes += 1; setOpen(next); };
    return <I18nProvider><ToolOutputDialog popup={{ open, title: 'shot.png', content: '', image }} onOpenChange={change} isMobile={phone} /></I18nProvider>;
}

const show = async (phone: boolean, url = badge) => {
    dom.window.happyDOM.setViewport({ width: phone ? 390 : 1280, height: 844 });
    await act(async () => { root.render(<Viewer phone={phone} url={url} />); });
    const picture = find<HTMLImageElement>('[data-image-frame] img');
    Object.defineProperties(picture, { naturalWidth: { configurable: true, value: 320 }, naturalHeight: { configurable: true, value: 240 } });
    await act(async () => { picture.dispatchEvent(new Event('load')); });
};
const draw = () => act(async () => {
    const canvas = find('[data-image-annotations]');
    for (const [type, at] of [['pointerdown', 30], ['pointermove', 90], ['pointerup', 90]] as const) {
        canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 2, pointerType: 'mouse', button: 0, clientX: at, clientY: at }));
    }
});
const press = async (target: Element, type: 'keydown' | 'keyup') => {
    const event = new KeyboardEvent(type, { bubbles: true, cancelable: true, key: ' ' });
    await act(async () => { target.dispatchEvent(event); });
    return event.defaultPrevented;
};
const marks = () => document.querySelectorAll('[data-image-annotations] > g:first-child > [data-mark]').length;

beforeEach(() => {
    closes = 0;
    reads.length = 0;
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    HTMLElement.prototype.getBoundingClientRect = function boundingRect(this: HTMLElement) {
        if (this.hasAttribute('data-image-frame')) return new DOMRect(0, 0, 390, 844);
        return this.hasAttribute('data-image-area') ? new DOMRect(0, 0, 1280, 844) : measure.call(this);
    };
    const fakes = [
        [dom.window.HTMLCanvasElement.prototype, {
            getContext: () => ({ drawImage() {}, measureText: () => ({ width: 80 }) }),
            toBlob: (done: BlobCallback) => done(new Blob(['png'], { type: 'image/png' })),
        }],
        [globalThis, {
            Image: class { async decode() {} },
            FileReader: class {
                result = badge;
                onload?: () => void;
                readAsDataURL() { reads.push(() => this.onload?.()); }
            },
        }],
    ] as const;
    for (const [target, replacements] of fakes) {
        for (const [name, value] of Object.entries(replacements)) {
            const previous = Object.getOwnPropertyDescriptor(target, name);
            Object.defineProperty(target, name, { configurable: true, writable: true, value });
            restores.push(() => { if (previous) Object.defineProperty(target, name, previous); else Reflect.deleteProperty(target, name); });
        }
    }
    input.selectAttachmentDraft(draft);
    input.setComposerAddress({ attachments: draft, inline: null });
});

afterEach(async () => {
    await act(async () => { root.unmount(); });
    host.remove();
    restores.splice(0).forEach((restore) => restore());
    HTMLElement.prototype.getBoundingClientRect = measure;
    useInputStore.setState(input);
});
afterAll(() => dom.restore());

test('a picture from another site stays viewable and offers no Annotate, since its pixels cannot be read', async () => {
    await show(false, 'https://elsewhere.test/shot.png');
    expect(find('[data-image-title-row]').textContent).toContain('shot.png');
    expect(document.querySelector('[data-image-annotator-toggle]')).toBeNull();
});

test('Back asks about unsaved marks, while a link to another screen closes the viewer and its question', async () => {
    await show(true);
    await click(find('[data-image-annotator-toggle]'));
    await draw();
    await act(async () => { closeTopmostBackLayer(); });
    if (!document.body.textContent?.includes('Keep your annotations?')) await act(async () => { closeTopmostBackLayer(); });
    expect(document.body.textContent).toContain('Keep your annotations?');
    expect(closes).toBe(0);
    await act(async () => { closeAllBackLayers(); });
    expect(closes).toBe(1);
    expect(document.querySelector('[data-image-viewer]')).toBeNull();
    expect(document.body.textContent).not.toContain('Keep your annotations?');
});

test('a tap that opens the text field keeps it through the mouse press the browser sends after', async () => {
    await show(true);
    await click(find('[data-image-annotator-toggle]'));
    await click(find('[aria-label="Text"]'));
    await draw();
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    await act(async () => { find('[data-image-annotations]').dispatchEvent(press); });
    expect(press.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(find('textarea'));
});

const startAttach = async () => {
    await show(false);
    await click(find('[data-image-annotator-toggle]'));
    await draw();
    await click(button('Add to chat'));
    for (let turn = 0; turn < 20 && reads.length === 0; turn += 1) await act(async () => { await Promise.resolve(); });
    expect(reads).toHaveLength(1);
};
const finishRead = () => act(async () => {
    reads[0]?.();
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
});

test('turning into the phone layout while the copy attaches still adds it once', async () => {
    await startAttach();
    await show(true);
    await finishRead();
    expect(useInputStore.getState().getAttachedFiles(draft).map((file) => file.filename)).toEqual(['shot-annotated.png']);
    expect(useInputStore.getState().consumePendingInputText()?.text).toBe('[shot-annotated.png]');
    expect(closes).toBe(1);
});

test('leaving the viewer while the copy attaches adds neither the file nor its chip', async () => {
    await startAttach();
    await act(async () => { closeAllBackLayers(); });
    await finishRead();
    expect(useInputStore.getState().getAttachedFiles(draft)).toEqual([]);
    expect(useInputStore.getState().pendingInputText).toBeNull();
});

test('Space presses a focused toolbar button, and over the picture it holds off drawing for a pan', async () => {
    await show(false);
    await click(find('[data-image-annotator-toggle]'));
    expect(await press(find('[aria-label="Arrow"]'), 'keydown')).toBe(false);
    await draw();
    expect(marks()).toBe(1);
    expect(await press(find('[data-image-annotations]'), 'keydown')).toBe(true);
    await draw();
    expect(marks()).toBe(1);
    await press(find('[data-image-annotations]'), 'keyup');
    await draw();
    expect(marks()).toBe(2);
});
