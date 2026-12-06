import React, { act } from 'react';
import { Window } from 'happy-dom';
import { expect, test } from 'bun:test';
import { createRoot } from 'react-dom/client';

import { I18nProvider } from '@/lib/i18n';
import { MachineTargetSection } from './MachineTargetItems';

test("a search for a machine worktree's branch keeps that machine and lists only the matching worktree", async () => {
    const win = new Window({ url: 'http://localhost' });
    const values = { window: win, document: win.document, Event: win.Event, navigator: win.navigator, IS_REACT_ACT_ENVIRONMENT: true };
    for (const [key, value] of Object.entries(values)) Object.defineProperty(globalThis, key, { configurable: true, value });
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const island = '/nodes/f0f00f5875a1/home/me/app';
    const attic = '/nodes/0123456789ab/home/me/app';
    const render = (query: string) => root.render(
        <I18nProvider>
            <MachineTargetSection
                machines={[{ value: island, label: 'island' }, { value: attic, label: 'attic' }]}
                worktrees={[
                    { value: `${island}-fix`, label: 'fix-login', root: island },
                    { value: `${island}-docs`, label: 'docs', root: island },
                    { value: `${attic}-spike`, label: 'spike', root: attic },
                ]}
                query={query} onClose={() => {}}
                renderRow={(value, label) => <div key={value} data-row={value}>{label}</div>}
            />
        </I18nProvider>,
    );
    const rows = () => Array.from(container.querySelectorAll('[data-row]')).map((node) => node.getAttribute('data-row'));
    try {
        await act(async () => render('fix-login'));
        expect(rows()).toEqual([island, `${island}-fix`]);
        await act(async () => render('attic'));
        expect(rows()).toEqual([attic, `${attic}-spike`]);
    } finally {
        await act(async () => root.unmount());
    }
});
