import React, { act } from 'react';
import { describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import type { DraftBranchPickerProps } from './DraftBranchPicker';

/**
 * Import the renderer after installing DOM globals captured by React and Base UI.
 * happy-dom lays nothing out; the list's virtualizer reads its viewport height
 * from clientHeight, set per window below.
 */
const VIEWPORT_HEIGHT = 192;

type Overrides = Partial<Omit<DraftBranchPickerProps, 'open' | 'onOpenChange' | 'triggerRef' | 'getComposerInput'>>;
interface Picker {
    open: () => Promise<HTMLInputElement>;
    openByShortcut: () => Promise<void>;
    search: () => HTMLInputElement | null;
    type: (text: string) => Promise<void>;
    key: (key: string, init?: KeyboardEventInit) => Promise<void>;
    values: () => string[];
    active: () => string | null | undefined;
    button: (text: string) => HTMLButtonElement | undefined;
    composer: HTMLElement;
    selected: string[];
    actions: string[];
}

const withPicker = async (overrides: Overrides, run: (picker: Picker) => Promise<void>) => {
    const dom = new Window({ url: 'http://localhost' });
    Object.defineProperty(dom.HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => VIEWPORT_HEIGHT });
    Object.defineProperty(dom.HTMLElement.prototype, 'scrollHeight', { configurable: true, get: () => 100_000 });
    const originals = new Map<string, PropertyDescriptor | undefined>();
    const globals = {
        window: dom,
        document: dom.document,
        navigator: dom.navigator,
        location: dom.location,
        localStorage: dom.localStorage,
        Element: dom.Element,
        HTMLElement: dom.HTMLElement,
        HTMLInputElement: dom.HTMLInputElement,
        Node: dom.Node,
        Event: dom.Event,
        KeyboardEvent: dom.KeyboardEvent,
        MouseEvent: dom.MouseEvent,
        PointerEvent: dom.PointerEvent,
        MutationObserver: dom.MutationObserver,
        ResizeObserver: dom.ResizeObserver,
        getComputedStyle: dom.getComputedStyle.bind(dom),
        requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
        cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
        IS_REACT_ACT_ENVIRONMENT: true,
    };
    for (const [name, value] of Object.entries(globals)) {
        originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
        Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    }
    const { createRoot } = await import('react-dom/client');
    const { DraftBranchPicker } = await import('./DraftBranchPicker');
    const { I18nProvider } = await import('@/lib/i18n');
    const composer = document.createElement('div');
    composer.tabIndex = 0;
    document.body.append(composer);
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    const selected: string[] = [];
    const actions: string[] = [];
    let setOpenFromOutside: ((open: boolean) => void) | null = null;
    const Harness = () => {
        const [open, setOpen] = React.useState(false);
        setOpenFromOutside = setOpen;
        const triggerRef = React.useRef<HTMLButtonElement>(null);
        return (
            <DraftBranchPicker
                open={open}
                onOpenChange={setOpen}
                triggerRef={triggerRef}
                getComposerInput={() => composer}
                selectedValue="/repo"
                selectedDirectory="/repo"
                selectedBranchLabel="main"
                selectedBranchIsKnown
                selectedIsSpace={false}
                selectedIsWorktree={false}
                hasUncommittedChanges={false}
                labelFolded={false}
                labelClassName=""
                shortcut=""
                projectRootBranchOption={{ value: '/repo', label: 'main' }}
                worktreeBranchOptions={[
                    { value: '/wt/feature-login', label: 'feature/login' },
                    { value: '/wt/feature-logout', label: 'feature/logout' },
                ]}
                spaceBranchOptions={[{ value: 'space:sandbox', label: 'sandbox' }]}
                remote={null}
                onSelect={(directory) => selected.push(directory)}
                onCreateQuickWorktree={() => actions.push('quick')}
                onCreateCustomWorktree={() => actions.push('custom')}
                onCreateSpace={() => actions.push('space')}
                {...overrides}
            />
        );
    };
    const search = () => document.querySelector<HTMLInputElement>('input[data-slot="command-input"]');
    const picker: Picker = {
        composer,
        selected,
        actions,
        search,
        // The application shortcut sets the controlled `open` prop without going through the trigger.
        openByShortcut: async () => {
            await act(async () => setOpenFromOutside?.(true));
        },
        open: async () => {
            const trigger = container.querySelector<HTMLButtonElement>('button');
            if (!trigger) throw new Error('Missing branch trigger');
            await act(async () => {
                const pointerInit: PointerEventInit = { bubbles: true, cancelable: true, button: 0, pointerId: 1, pointerType: 'mouse' };
                const mouseInit: MouseEventInit = { bubbles: true, cancelable: true, button: 0 };
                trigger.dispatchEvent(new window.PointerEvent('pointerdown', pointerInit));
                trigger.dispatchEvent(new window.MouseEvent('mousedown', mouseInit));
                trigger.dispatchEvent(new window.PointerEvent('pointerup', pointerInit));
                trigger.dispatchEvent(new window.MouseEvent('mouseup', mouseInit));
                trigger.dispatchEvent(new window.MouseEvent('click', mouseInit));
            });
            const input = search();
            if (!input) throw new Error('Missing branch search input');
            return input;
        },
        type: async (text) => {
            const input = search();
            if (!input) throw new Error('Missing branch search input');
            await act(async () => {
                Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(input, text);
                input.dispatchEvent(new window.Event('input', { bubbles: true }));
            });
        },
        key: async (key, init) => {
            const focused = document.activeElement;
            const target = focused instanceof window.HTMLElement ? focused : search();
            await act(async () => {
                target?.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
            });
            // Setting scrollTop fires no scroll event in happy-dom; a browser would, and the virtualizer listens for it.
            await act(async () => {
                document.querySelector('[role="listbox"]')?.dispatchEvent(new window.Event('scroll'));
            });
        },
        values: () => [...document.querySelectorAll('[role="option"]')].map((item) => item.getAttribute('data-value') ?? ''),
        active: () => document.querySelector('[role="option"][aria-selected="true"]')?.getAttribute('data-value'),
        button: (text) => [...document.querySelectorAll('button')].find((element) => element.textContent?.trim() === text),
    };
    try {
        await act(async () => root.render(<I18nProvider><Harness /></I18nProvider>));
        await run(picker);
    } finally {
        await act(async () => root.unmount());
        await dom.happyDOM.abort();
        for (const [name, descriptor] of originals) {
            if (descriptor) Object.defineProperty(globalThis, name, descriptor);
            else Reflect.deleteProperty(globalThis, name);
        }
    }
};

describe('draft branch picker on desktop', () => {
    test('search filters the root, worktrees and spaces, says when nothing matches, and starts empty on reopen', async () => {
        await withPicker({}, async (picker) => {
            const input = await picker.open();
            expect(document.activeElement === input).toBe(true);
            expect(picker.values()).toEqual(['/repo', '/wt/feature-login', '/wt/feature-logout', 'space:sandbox']);
            expect(picker.active()).toBe('/repo');

            await picker.type('logout');
            expect(picker.values()).toEqual(['/wt/feature-logout']);
            expect(picker.active()).toBe('/wt/feature-logout');
            await picker.type('sandbox');
            expect(picker.values()).toEqual(['space:sandbox']);
            await picker.type('main');
            expect(picker.values()).toEqual(['/repo']);

            await picker.type('zzzzqqq');
            expect(picker.values()).toEqual([]);
            expect(document.querySelector('[role="status"]')?.textContent).toBe('No branches or worktrees found.');
            await picker.key('Enter');
            expect(picker.selected).toEqual([]);

            await picker.key('Escape');
            expect(picker.search()).toBeNull();
            const reopened = await picker.open();
            expect(reopened.value).toBe('');
            expect(picker.values()).toHaveLength(4);
        });
    });

    for (const keys of [['ArrowDown', 'ArrowUp'], ['n', 'p']]) {
        test(`${keys.join('/')} move through the results and Enter picks one and returns focus to the composer`, async () => {
            await withPicker({}, async (picker) => {
                const input = await picker.open();
                await picker.type('feature');
                expect(picker.active()).toBe('/wt/feature-login');
                for (const [index, key] of keys.entries()) {
                    await picker.key(key, { ctrlKey: key.length === 1 });
                    expect(picker.active()).toBe(index === 0 ? '/wt/feature-logout' : '/wt/feature-login');
                    expect(document.activeElement === input).toBe(true);
                }
                await picker.key('ArrowDown');
                await picker.key('Enter');
                expect(picker.selected).toEqual(['/wt/feature-logout']);
                expect(picker.search()).toBeNull();
                expect(document.activeElement === picker.composer).toBe(true);
            });
        });
    }

    test('the create actions stay outside the results, reachable while filtering, and Enter on them never picks the active row', async () => {
        for (const [label, action] of [['Quick worktree', 'quick'], ['New worktree…', 'custom'], ['New isolated space…', 'space']] as const) {
            await withPicker({}, async (picker) => {
                await picker.open();
                await picker.type('feature');
                const button = picker.button(label);
                expect(button).toBeDefined();
                expect(button?.closest('[role="listbox"]')).toBeNull();
                expect(picker.active()).toBe('/wt/feature-login');
                await act(async () => button!.focus());
                await picker.key('Enter');
                expect(picker.selected).toEqual([]);
                await act(async () => button!.click());
                expect(picker.actions).toEqual([action]);
                expect(picker.selected).toEqual([]);
                expect(picker.search()).toBeNull();
            });
        }
    });

    test('a long list mounts only the rows in view, and the keyboard and search reach rows past them', async () => {
        const worktrees = Array.from({ length: 450 }, (_, index) => ({ value: `/wt/${index}`, label: `branch-${String(index).padStart(3, '0')}` }));
        await withPicker({ worktreeBranchOptions: worktrees, spaceBranchOptions: [] }, async (picker) => {
            await picker.open();
            const mounted = picker.values().length;
            expect(mounted).toBeGreaterThan(0);
            expect(mounted).toBeLessThan(40);
            expect(picker.values()).not.toContain('/wt/60');

            for (let step = 0; step < 60; step += 1) await picker.key('ArrowDown');
            expect(picker.active()).toBe('/wt/59');
            expect(picker.values()).not.toContain('/repo');
            expect(picker.values().length).toBeLessThan(40);
            await picker.key('Enter');
            expect(picker.selected).toEqual(['/wt/59']);

            await picker.open();
            await picker.type('branch-449');
            expect(picker.values()[0]).toBe('/wt/449');
            await picker.key('Enter');
            expect(picker.selected).toEqual(['/wt/59', '/wt/449']);
        });
    });

    test('opened by its shortcut with a worktree selected, Enter keeps that worktree instead of the project root', async () => {
        await withPicker({ selectedValue: '/wt/feature-logout', selectedDirectory: '/wt/feature-logout', selectedBranchLabel: 'feature/logout', selectedIsWorktree: true }, async (picker) => {
            await picker.openByShortcut();
            expect(picker.active()).toBe('/wt/feature-logout');
            await picker.key('Enter');
            expect(picker.selected).toEqual(['/wt/feature-logout']);
        });
    });

    test('a worktree deep in a long list opens in view as the active row', async () => {
        const worktrees = Array.from({ length: 450 }, (_, index) => ({ value: `/wt/${index}`, label: `branch-${String(index).padStart(3, '0')}` }));
        await withPicker({ worktreeBranchOptions: worktrees, spaceBranchOptions: [], selectedValue: '/wt/300', selectedDirectory: '/wt/300', selectedIsWorktree: true }, async (picker) => {
            await picker.openByShortcut();
            expect(picker.values()).toContain('/wt/300');
            expect(picker.active()).toBe('/wt/300');
            await picker.key('Enter');
            expect(picker.selected).toEqual(['/wt/300']);
        });
    });

    test("with another machine selected it lists and filters that machine's root and worktrees", async () => {
        const created: string[] = [];
        await withPicker({
            selectedValue: '/nodes/n1/app',
            selectedDirectory: '/nodes/n1/app',
            selectedBranchLabel: 'island',
            remote: {
                root: '/nodes/n1/app',
                target: { value: '/nodes/n1/app', label: 'island', startsInWorktree: true },
                machineLabel: 'island',
                worktrees: [{ value: '/nodes/n1/app-fix', label: 'fix-login', root: '/nodes/n1/app' }],
                onCreateWorktree: (root, kind) => { created.push(`${kind}:${root}`); },
            },
        }, async (picker) => {
            await picker.open();
            expect(picker.values()).toEqual(['/nodes/n1/app', '/nodes/n1/app-fix']);
            expect(document.body.textContent).toContain('Starts in a new worktree on island');
            expect(picker.button('New isolated space…')).toBeUndefined();
            await picker.type('fix');
            expect(picker.values()).toEqual(['/nodes/n1/app-fix']);
            await act(async () => picker.button('Quick worktree')!.click());
            expect(created).toEqual(['quick:/nodes/n1/app']);
        });
    });
});
