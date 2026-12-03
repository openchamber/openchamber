import React, { act } from 'react';
import { afterAll, expect, test } from 'bun:test';
import { installDom } from './testing/dom';

const dom = installDom();
const { ParityHarness } = await import('./testing/parity');
const { islandHost } = await import('./dom');

afterAll(() => dom.restore());

const settle = () => act(async () => { await Promise.resolve(); });

test('an overlay holds its anchor row until it closes, once', async () => {
    const harness = new ParityHarness();
    try {
        await harness.render();
        const anchor = document.createElement('button');
        harness.native.append(anchor);
        const holds: HTMLElement[] = [];
        let releases = 0;
        harness.hub.setRowHolder((target) => {
            holds.push(target);
            return () => { releases += 1; };
        });
        const overlay = harness.hub.open(anchor, <div data-overlay="">Menu</div>);
        await settle();
        expect(holds.length === 1 && holds[0] === anchor).toBe(true);
        expect(document.querySelectorAll('[data-overlay]')).toHaveLength(1);
        overlay.update(<div data-overlay="">Menu 2</div>);
        await settle();
        expect(document.querySelector('[data-overlay]')?.textContent).toBe('Menu 2');
        overlay.close();
        overlay.close();
        await settle();
        expect(releases).toBe(1);
        expect(document.querySelectorAll('[data-overlay]')).toHaveLength(0);
    } finally {
        harness.hub.setRowHolder(null);
        await harness.dispose();
    }
});

test('the parity harness compares React output with native DOM through island hosts', async () => {
    const harness = new ParityHarness();
    try {
        await harness.render(<div className="row" data-kind="text"><span title="x">Hello</span></div>);
        const row = document.createElement('div');
        row.setAttribute('data-kind', 'text');
        row.className = 'row';
        const host = islandHost('span');
        row.append(host);
        harness.native.append(row);
        harness.hub.mount(host, <span title="x">Hello</span>);
        await harness.commit();
        expect(harness.nativeHtml()).toBe(harness.oracleHtml());
    } finally {
        await harness.dispose();
    }
});

test('open overlays move their holds to a new row holder', async () => {
    const harness = new ParityHarness();
    try {
        await harness.render();
        const anchor = document.createElement('button');
        harness.native.append(anchor);
        const overlay = harness.hub.open(anchor, <div data-overlay="">Menu</div>);
        const held: string[] = [];
        const holder = (name: string) => (target: HTMLElement) => {
            held.push(`${name}:hold:${target === anchor}`);
            return () => { held.push(`${name}:release`); };
        };
        harness.hub.setRowHolder(holder('first'));
        harness.hub.setRowHolder(holder('second'));
        overlay.close();
        harness.hub.setRowHolder(null);
        expect(held).toEqual(['first:hold:true', 'first:release', 'second:hold:true', 'second:release']);
        await settle();
    } finally {
        harness.hub.setRowHolder(null);
        await harness.dispose();
    }
});


test('parity HTML keeps generated id references distinct', async () => {
    const { parityHtml } = await import('./testing/parity');
    const markup = (describedBy: string) => {
        const node = document.createElement('div');
        node.innerHTML = `<button aria-describedby="${describedBy}"></button><span id="_r_1_"></span><span id="_r_2_"></span>`;
        return parityHtml(node);
    };
    expect(markup('_r_1_')).toBe(markup('_r_1_'));
    expect(markup('_r_1_') === markup('_r_2_')).toBe(false);
});
