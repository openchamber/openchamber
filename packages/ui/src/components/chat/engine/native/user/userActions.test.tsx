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

test('More actions keeps keyboard menu semantics across rewind capability states in a sticky prompt', async () => {
    const harness = new ParityHarness();
    const baseContext = await harness.render();
    const message = {
        message: {
            info: { role: 'user', id: 'msg_prompt', sessionID: harness.sessionId, time: { created: 123 } },
            parts: [{ type: 'text', id: 'part_prompt', sessionID: harness.sessionId, messageID: 'msg_prompt', text: 'Run the checks.' }],
        },
    } satisfies Parameters<typeof createNativeUserMessage>[0];
    const view = createNativeUserMessage(message, { ...baseContext, conversationOnlyRewind: undefined });
    const sticky = document.createElement('div');
    sticky.setAttribute('data-turn-sticky-header', '');
    try {
        await harness.commit(() => { sticky.append(view.element); harness.native.append(sticky); });
        const rewind = view.element.querySelector<HTMLButtonElement>('[aria-label="Revert to this message"]');
        const more = view.element.querySelector<HTMLButtonElement>('[aria-label="More actions"]');
        if (!rewind || !more) throw new Error('Missing prompt actions');

        for (const support of [undefined, false, true] as const) {
            await harness.commit(() => view.update(message, { ...baseContext, conversationOnlyRewind: support }));
            expect(rewind.disabled).toBe(support === undefined);
            more.focus();
            expect(document.activeElement).toBe(more);
            rewind.focus();
            if (rewind.disabled) expect(document.activeElement).toBe(more);
            else more.focus();
            for (const key of ['ArrowDown', 'ArrowUp'] as const) {
                await act(async () => {
                    more.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
                    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
                });
                expect(harness.hub.getOverlaySnapshot().map(({ anchor }) => anchor === more)).toEqual([true]);
                const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])')];
                expect(document.activeElement).toBe(key === 'ArrowDown' ? items[0] : items.at(-1));
                await act(async () => { more.click(); });
                expect(harness.hub.getOverlaySnapshot()).toHaveLength(0);
                more.focus();
            }
        }
    } finally {
        await harness.commit(view.dispose);
        await harness.dispose();
        sticky.remove();
    }
});

test('the prompt rewind follows conversation-only capability transitions without guessing while the check is pending', async () => {
    const { useSessionUIStore } = await import('@/sync/session-ui-store');
    const harness = new ParityHarness();
    const baseContext = await harness.render();
    const message = {
        message: {
            info: { role: 'user', id: 'msg_prompt', sessionID: harness.sessionId, time: { created: 123 } },
            parts: [{ type: 'text', id: 'part_prompt', sessionID: harness.sessionId, messageID: 'msg_prompt', text: 'Run the checks.' }],
        },
    } satisfies Parameters<typeof createNativeUserMessage>[0];
    const view = createNativeUserMessage(message, { ...baseContext, conversationOnlyRewind: undefined });
    const calls: unknown[][] = [];
    const revertToMessage = useSessionUIStore.getState().revertToMessage;
    useSessionUIStore.setState({
        revertToMessage: async (...args) => { calls.push(args); return { filesUnchanged: false }; },
    });
    try {
        await harness.commit(() => harness.native.append(view.element));
        const trigger = view.element.querySelector<HTMLButtonElement>('[aria-label="Revert to this message"]');
        if (!trigger) throw new Error('No rewind trigger');
        expect(trigger.disabled).toBe(true);
        await act(async () => { trigger.click(); });
        await settle();
        expect(document.querySelectorAll('[role="menuitem"]')).toHaveLength(0);
        expect(calls).toEqual([]);

        await harness.commit(() => view.update(message, { ...baseContext, conversationOnlyRewind: false }));
        expect(trigger.disabled).toBe(false);
        expect(trigger.hasAttribute('aria-haspopup')).toBe(false);
        await act(async () => { trigger.click(); });
        await settle();
        expect(calls).toEqual([[harness.sessionId, 'msg_prompt', { files: true }]]);

        await harness.commit(() => view.update(message, { ...baseContext, conversationOnlyRewind: true }));
        expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
        await act(async () => { trigger.click(); });
        await settle();
        const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
        expect(items.map((item) => item.textContent)).toEqual(['Rewind conversation only', 'Rewind conversation and files']);
        await act(async () => { items[0]?.click(); });
        expect(calls).toEqual([
            [harness.sessionId, 'msg_prompt', { files: true }],
            [harness.sessionId, 'msg_prompt', { files: false }],
        ]);
    } finally {
        useSessionUIStore.setState({ revertToMessage });
        await harness.commit(view.dispose);
        await harness.dispose();
    }
});
