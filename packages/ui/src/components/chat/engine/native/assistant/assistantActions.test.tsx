import { act } from 'react';
import { afterAll, expect, test } from 'bun:test';
import { installDom } from '../testing/dom';

const dom = installDom();
const { ParityHarness } = await import('../testing/parity');
const { createNativeAssistantMessage } = await import('./assistantMessage');
afterAll(() => dom.restore());

const settle = () => act(async () => { await Promise.resolve(); });

async function answer() {
    const harness = new ParityHarness();
    const context = await harness.render();
    const view = createNativeAssistantMessage({
        message: {
            info: { role: 'assistant', id: 'msg_answer', sessionID: harness.sessionId, agent: 'build', providerID: 'provider', modelID: 'model',
                finish: 'stop', time: { created: 123, completed: 234 }, cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } } },
            parts: [{ type: 'text', id: 'part_text', sessionID: harness.sessionId, messageID: 'msg_answer', text: 'Done.' }],
        },
        turnGroupingContext: {
            turnId: 'msg_prompt', userMessageCreatedAt: 100, isLastAssistantInTurn: true, isFirstAssistantInTurn: true,
            isLatestTurn: true, hasTools: false, hasReasoning: false, isWorking: false,
        },
    }, context);
    await harness.commit(() => harness.native.append(view.element));
    const trigger = view.element.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]');
    if (!trigger) throw new Error('No menu trigger');
    return { harness, view, trigger };
}

test('a keyboard click opens the menu with focus on its first action', async () => {
    const { harness, view, trigger } = await answer();
    try {
        trigger.focus();
        await act(async () => { trigger.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })); });
        await settle();
        expect(harness.hub.getOverlaySnapshot()).toHaveLength(1);
        expect(document.activeElement?.getAttribute('role')).toBe('menuitem');
    } finally {
        await harness.commit(view.dispose);
        await harness.dispose();
    }
});

test('pressing the trigger of an open menu closes it and does not open it again', async () => {
    const { harness, view, trigger } = await answer();
    try {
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
        expect(trigger.getAttribute('aria-expanded')).toBe('false');
    } finally {
        await harness.commit(view.dispose);
        await harness.dispose();
    }
});
