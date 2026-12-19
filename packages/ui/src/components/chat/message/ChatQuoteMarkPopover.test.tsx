import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';

import { I18nProvider } from '@/lib/i18n';

import { ChatQuoteMarkPopover } from './ChatQuoteMarkPopover';

describe('chat quote mark popover', () => {
    let dom: Window;
    let root: Root;
    let restoreGlobals: () => void;
    let editingChanges: boolean[];
    let saved: string[];
    let removed: number;
    let jumps: number;
    let anchorRect: DOMRect;

    beforeEach(() => {
        dom = new Window({ url: 'https://app.test' });
        const globals = {
            window: dom,
            document: dom.document,
            navigator: dom.navigator,
            HTMLElement: dom.HTMLElement,
            Element: dom.Element,
            Node: dom.Node,
            DOMRect: dom.DOMRect,
            MutationObserver: dom.MutationObserver,
            ResizeObserver: dom.ResizeObserver,
            requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
            cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
            getComputedStyle: dom.getComputedStyle.bind(dom),
            localStorage: dom.localStorage,
            IS_REACT_ACT_ENVIRONMENT: true,
        };
        const previous = Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
        for (const [name, value] of Object.entries(globals)) {
            Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
        }
        restoreGlobals = () => {
            for (const [name, descriptor] of previous) {
                if (descriptor) Object.defineProperty(globalThis, name, descriptor);
                else Reflect.deleteProperty(globalThis, name);
            }
        };
        const host = document.createElement('div');
        document.body.append(host);
        root = createRoot(host);
        editingChanges = [];
        saved = [];
        removed = 0;
        jumps = 0;
        anchorRect = new DOMRect(20, 20, 120, 20);
    });

    afterEach(async () => {
        await act(async () => { root.unmount(); });
        dom.close();
        restoreGlobals();
    });

    const render = async ({ number, readOnly, editing, comment }: {
        number?: number; readOnly: boolean; editing: boolean; comment: string;
    }) => {
        await act(async () => {
            root.render(
                <I18nProvider>
                    <ChatQuoteMarkPopover
                        anchorRect={anchorRect}
                        number={number}
                        readOnly={readOnly}
                        comment={comment}
                        editing={editing}
                        onEditingChange={(next) => { editingChanges.push(next); }}
                        onSave={(text) => { saved.push(text); return true; }}
                        onRemove={() => { removed += 1; }}
                        onJumpToMessage={() => { jumps += 1; }}
                    />
                </I18nProvider>,
            );
        });
    };

    test('draft popovers show the numbered capsule, comment, edit and remove actions, and keep the capsule while editing', async () => {
        await render({ number: 2, readOnly: false, editing: false, comment: 'Draft note' });
        const capsule = document.querySelector<HTMLElement>('[data-chat-quote-number="2"]');
        expect(capsule?.textContent).toBe('2');
        expect(capsule?.className).toContain('bg-[var(--primary-base)]');
        expect(document.body.textContent).toContain('Draft note');
        expect(document.querySelector('textarea')).toBeNull();
        expect(document.querySelector('button[aria-label="Edit comment"]')).not.toBeNull();
        expect(document.querySelector('button[aria-label="Remove"]')).not.toBeNull();
        expect(document.body.textContent).not.toContain('Jump to the user message');

        await act(async () => { document.querySelector<HTMLButtonElement>('button[aria-label="Edit comment"]')?.click(); });
        expect(editingChanges).toEqual([true]);

        await render({ number: 2, readOnly: false, editing: true, comment: 'Draft note' });
        expect(document.querySelector<HTMLTextAreaElement>('textarea')?.value).toBe('Draft note');
        expect(document.querySelector('[data-chat-quote-number="2"]')).not.toBeNull();
        expect(document.body.textContent).not.toContain('Jump to the user message');
    });

    test('read-only popovers show comment and jump button without a capsule, edit, remove or a textarea even when editing was requested', async () => {
        await render({ readOnly: true, editing: true, comment: 'Sent comment' });
        expect(document.querySelector('[data-chat-quote-number]')).toBeNull();
        expect(document.body.textContent).toContain('Sent comment');
        expect(document.querySelector('textarea')).toBeNull();
        expect(document.querySelector('button[aria-label="Edit comment"]')).toBeNull();
        expect(document.querySelector('button[aria-label="Remove"]')).toBeNull();
        expect(editingChanges).toEqual([]);
        expect(saved).toEqual([]);
        expect(removed).toBe(0);
        const jump = [...document.querySelectorAll<HTMLButtonElement>('button')]
            .find((button) => button.textContent?.includes('Jump to the user message'));
        expect(jump).toBeDefined();
        await act(async () => { jump?.click(); });
        expect(jumps).toBe(1);
        expect(editingChanges).toEqual([]);
    });
});
