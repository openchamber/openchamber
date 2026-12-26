import { act } from 'react';
import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test';
import type { TextPart } from '@/lib/opencode/model';
import { installDom } from '../testing/dom';

const dom = installDom();
const { ParityHarness } = await import('../testing/parity');
const { createAssistantTextPart } = await import('./assistantTextPart');
const native = {
    rect: HTMLElement.prototype.getBoundingClientRect,
    scrollHeight: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollHeight'),
    frame: window.requestAnimationFrame,
};
let frames: FrameRequestCallback[] = [];
let time = 0;

const contentHeight = (element: Element): number => (
    element.parentElement?.hasAttribute('data-oc-streamdown')
        ? element.textContent?.length ?? 0
        : [...element.children].reduce((total, child) => total + shownHeight(child), 0)
);
const shownHeight = (element: Element): number => (
    element instanceof HTMLElement && element.style.height ? Number.parseFloat(element.style.height) : contentHeight(element)
);

beforeEach(() => {
    frames = [];
    HTMLElement.prototype.getBoundingClientRect = function rect() { return new DOMRect(0, 0, 100, shownHeight(this)); };
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get() { return contentHeight(this); } });
    window.requestAnimationFrame = (run) => frames.push(run);
});

afterEach(() => {
    HTMLElement.prototype.getBoundingClientRect = native.rect;
    if (native.scrollHeight) Object.defineProperty(HTMLElement.prototype, 'scrollHeight', native.scrollHeight);
    else Reflect.deleteProperty(HTMLElement.prototype, 'scrollHeight');
    window.requestAnimationFrame = native.frame;
});

afterAll(() => dom.restore());

const streamed = async () => {
    const harness = new ParityHarness();
    const context = await harness.render();
    const host = document.createElement('div');
    const anchor = document.createComment('');
    host.append(anchor);
    document.body.append(host);
    const view = createAssistantTextPart(anchor, () => undefined);
    const heights: number[] = [];
    const write = (text: string) => {
        const part: TextPart = { type: 'text', id: 'part', sessionID: harness.sessionId, messageID: 'message', text, time: { start: 1 } };
        view.update({ part, messageId: 'message', streamPhase: 'streaming', start: 0, end: undefined }, context);
    };
    const run = async (count: number) => {
        for (let index = 0; index < count; index += 1) {
            time += 1000 / 60;
            await act(async () => { for (const frame of frames.splice(0)) frame(time); });
            heights.push(shownHeight(host));
        }
    };
    const largestStep = () => Math.max(...heights.slice(1).map((height, index) => Math.abs(height - heights[index])));
    const dispose = async () => {
        await harness.commit(view.dispose);
        host.remove();
        await harness.dispose();
    };
    return { harness, host, write, run, heights, largestStep, dispose };
};

const words = (count: number) => 'word '.repeat(count / 5).trim();

test('paragraphs that land while the text still grows glide on from where it is', async () => {
    const reply = await streamed();
    try {
        reply.write('Start.\n\n');
        await reply.run(2);
        reply.write(`Start.\n\n${words(200)}\n\n`);
        await reply.run(6);
        expect(shownHeight(reply.host)).toBeLessThan(195);
        reply.write(`Start.\n\n${words(200)}\n\n${words(150)}\n\n${words(150)}\n\n`);
        await reply.run(80);
        expect(reply.largestStep()).toBeLessThan(75);
        expect(reply.heights.every((height, index) => index === 0 || height >= reply.heights[index - 1] - 0.01)).toBe(true);
        expect(shownHeight(reply.host)).toBe(contentHeight(reply.host));
        expect(shownHeight(reply.host)).toBeGreaterThan(490);
        expect(reply.host.querySelector('[data-height-motion]')).toBeNull();
    } finally {
        await reply.dispose();
    }
});

test('a table, which gets its rows after the text is written, glides in as well', async () => {
    const reply = await streamed();
    try {
        reply.write('Start.\n\n');
        await reply.run(2);
        reply.write(`Start.\n\n| Name | Value |\n|---|---|\n| ${words(200)} | one |\n\n`);
        await reply.run(1);
        await reply.harness.commit(() => undefined);
        await reply.run(80);
        expect(shownHeight(reply.host)).toBeGreaterThan(200);
        expect(reply.largestStep()).toBeLessThan(40);
    } finally {
        await reply.dispose();
    }
});

test('text that arrives before the chat is on screen takes its full height at once, and later text glides', async () => {
    const reply = await streamed();
    try {
        reply.write('Start.\n\n');
        await reply.run(2);
        reply.write(`Start.\n\n${words(200)}\n\n`);
        await reply.run(3);
        reply.host.setAttribute('data-unseen', '');
        await reply.run(1);
        expect(reply.host.querySelector('[data-height-motion]')).toBeNull();
        reply.write(`Start.\n\n${words(200)}\n\n${words(150)}\n\n`);
        expect(reply.host.textContent).toContain(words(150));
        expect(shownHeight(reply.host)).toBe(contentHeight(reply.host));
        expect(shownHeight(reply.host)).toBeGreaterThan(345);
        expect(reply.host.querySelector('[data-height-motion]')).toBeNull();
        reply.host.removeAttribute('data-unseen');
        reply.write(`Start.\n\n${words(200)}\n\n${words(150)}\n\n${words(150)}\n\n`);
        await reply.run(2);
        expect(reply.host.querySelector('[data-height-motion]')).not.toBeNull();
        expect(shownHeight(reply.host)).toBeLessThan(450);
        await reply.run(80);
        expect(shownHeight(reply.host)).toBeGreaterThan(490);
    } finally {
        await reply.dispose();
    }
});
