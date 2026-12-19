import { act } from 'react';
import { afterAll, expect, test } from 'bun:test';
import type { Part, UserMessage } from '@/lib/opencode/model';
import { installDom } from '../testing/dom';

const dom = installDom();
const { ParityHarness } = await import('../testing/parity');
const { createNativeUserMessage } = await import('./userMessage');
afterAll(() => dom.restore());

const settle = () => act(async () => { await Promise.resolve(); });

const STEER_ACTIONS = ['Edit', 'Send after the current reply', 'Delete'];

test('a steer waiting in the inbox offers to edit, defer or delete it; an unechoed or delivered one does not', async () => {
    const { createOptimisticItem } = await import('@/sync/optimistic');
    const harness = new ParityHarness();
    const context = await harness.render();
    const message = (waiting: Pick<UserMessage, 'pending' | 'steer'>) => ({
        info: { role: 'user', id: 'msg_steer', sessionID: harness.sessionId, time: { created: 123 }, ...waiting } satisfies UserMessage,
        parts: [{ type: 'text', id: 'part_steer', sessionID: harness.sessionId, messageID: 'msg_steer', text: 'Also run the tests.' }] satisfies Part[],
    });
    const menuItems = async (input: ReturnType<typeof message>) => {
        const view = createNativeUserMessage({ message: input }, context);
        try {
            await harness.commit(() => harness.native.append(view.element));
            const trigger = view.element.querySelector<HTMLButtonElement>('[aria-label="More actions"]');
            await act(async () => { trigger?.click(); });
            await settle();
            return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((item) => item.textContent);
        } finally {
            await harness.commit(view.dispose);
        }
    };
    try {
        const held = await menuItems(message({ pending: true, steer: true }));
        expect(held.slice(0, 3)).toEqual(STEER_ACTIONS);
        expect(held).not.toContain('Fork from here');

        const unechoed = message({ pending: true, steer: true });
        createOptimisticItem(unechoed.info, unechoed.parts);
        const sending = await menuItems(unechoed);
        expect(sending.filter((label) => STEER_ACTIONS.includes(label ?? ''))).toEqual([]);

        const delivered = await menuItems(message({}));
        expect(delivered.filter((label) => STEER_ACTIONS.includes(label ?? ''))).toEqual([]);
        expect(delivered).toContain('Fork from here');
    } finally {
        await harness.dispose();
    }
});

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
        const trigger = view.element.querySelector<HTMLButtonElement>('[aria-label="More actions"]');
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
