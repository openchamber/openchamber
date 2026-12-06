import { act } from 'react';
import { afterAll, expect, test } from 'bun:test';
import { installDom } from '../testing/dom';

const dom = installDom();
const { ParityHarness } = await import('../testing/parity');
const { createNativeUserMessage } = await import('./userMessage');
afterAll(() => dom.restore());

const settle = () => act(async () => { await Promise.resolve(); });

test('pressing the more trigger of an open prompt menu closes it and does not open it again', async () => {
    const harness = new ParityHarness();
    const context = await harness.render();
    const view = createNativeUserMessage({
        message: {
            info: { role: 'user', id: 'msg_prompt', sessionID: harness.sessionId, time: { created: 123 } },
            parts: [{ type: 'text', id: 'part_prompt', sessionID: harness.sessionId, messageID: 'msg_prompt', text: 'Run the checks.' }],
        },
    }, context);
    try {
        await harness.commit(() => harness.native.append(view.element));
        const trigger = view.element.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]');
        if (!trigger) throw new Error('No menu trigger');
        await act(async () => { trigger.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })); });
        await settle();
        expect(harness.hub.getOverlaySnapshot()).toHaveLength(1);
        await act(async () => {
            trigger.dispatchEvent(new PointerEvent('pointerdown', { button: 0, pointerType: 'mouse', bubbles: true, cancelable: true }));
            trigger.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true, cancelable: true }));
        });
        await settle();
        await act(async () => { trigger.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })); });
        await settle();
        expect(harness.hub.getOverlaySnapshot()).toHaveLength(0);
    } finally {
        await harness.commit(view.dispose);
        await harness.dispose();
    }
});
