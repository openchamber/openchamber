import { afterAll, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import type { FilePart } from '@/lib/opencode/model';
import type { AssistantMessageInput } from './assistantMessage';
import { installDom } from '../testing/dom';

const dom = installDom();
const { ParityHarness, parityHtml } = await import('../testing/parity');
const { createNativeAssistantMessage } = await import('./assistantMessage');
const { MessageFilesDisplay } = await import('../../../FileAttachment');
const { useDirectoryStore } = await import('@/stores/useDirectoryStore');
const { useUIStore } = await import('@/stores/useUIStore');
await import('../../../message/ToolOutputDialog');

afterAll(() => dom.restore());

const sessionID = 'assistant-files-parity';
const messageID = 'answer';
const file = (filename: string, mime: string, url: string, size?: number): FilePart & { size?: number } =>
    ({ type: 'file', id: filename, sessionID, messageID, filename, mime, url, size });
const image = file('chart.png', 'image/png', 'data:image/png;base64,AA==', 1024);
const text = file('out\\report.txt', 'text/plain', 'data:text/plain;base64,SGVsbG8=', 5);
const pdf = file('report.pdf', 'application/pdf', 'data:application/pdf;base64,AA==');
const issue = file('  Team / fix the layout  ', 'application/vnd.github.issue-link', 'https://example.test/item/42');
const diagram = { ...file('chart.drawio', 'application/octet-stream', 'file:///ignored'), source: { type: 'file', path: '/project/chart.drawio' } };
const incomplete = file('', 'image/png', '');

const input = (parts: FilePart[]): AssistantMessageInput => ({
    message: { info: { id: messageID, sessionID, role: 'assistant', agent: 'build', providerID: 'test', modelID: 'test',
        time: { created: 1, completed: 2 }, finish: 'stop' }, parts },
});

const gridSelector = '.grid.gap-2';

function grid(root: ParentNode): HTMLElement {
    const node = root.querySelector(gridSelector);
    if (!(node instanceof HTMLElement)) throw new Error('Attachment grid did not render');
    return node;
}

function gridHtml(node: HTMLElement): string {
    const host = document.createElement('div');
    host.append(node.cloneNode(true));
    for (const button of host.querySelectorAll('button')) {
        if (button.getAttribute('data-slot') === 'tooltip-trigger') {
            button.removeAttribute('data-slot');
            button.removeAttribute('data-base-ui-tooltip-trigger');
            button.removeAttribute('id');
        }
        button.removeAttribute('data-row-tooltip');
    }
    return parityHtml(host);
}

function tile(root: ParentNode, name: string): HTMLButtonElement {
    const button = [...grid(root).querySelectorAll('button')].find((node) => node.querySelector('p')?.textContent === name);
    if (!button) throw new Error(`Missing attachment ${name}`);
    return button;
}

test('file, diagram and issue tiles keep their markup and mount no row islands', async () => {
    const harness = new ParityHarness(sessionID);
    const files = [text, pdf, issue, diagram, incomplete, file('ignored', '', '')];
    const context = await harness.render(<MessageFilesDisplay files={files} />);
    const view = createNativeAssistantMessage(input(files), context);
    const previousDirectory = useDirectoryStore.getState().currentDirectory;
    const openFile = spyOn(useUIStore.getState(), 'openContextFile').mockImplementation(() => {});
    const openExternal = spyOn(window, 'open').mockImplementation(() => null);
    try {
        await harness.commit(() => harness.native.append(view.element));
        const native = grid(harness.native);
        expect(gridHtml(native)).toBe(gridHtml(grid(document)));
        expect(harness.hub.getSnapshot().filter(({ node }) => node.contains(native) || native.contains(node))).toHaveLength(0);
        expect([...native.querySelectorAll('button')].map((button) => button.dataset.rowTooltip)).toEqual([
            'report.txt (5 B)', 'report.pdf', 'Team / fix the layout', 'Open in diagram view', 'Unnamed file',
        ]);
        await act(async () => {
            useDirectoryStore.setState({ currentDirectory: '/project' });
            tile(harness.native, diagram.filename ?? '').click();
        });
        expect(openFile.mock.calls).toEqual([['/project', diagram.source.path]]);
        await act(async () => tile(harness.native, 'Team / fix the layout').dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true })));
        expect(openExternal.mock.calls).toEqual([[issue.url, '_blank', 'noopener,noreferrer']]);
        expect(harness.hub.getOverlaySnapshot()).toHaveLength(0);
    } finally {
        openExternal.mockRestore();
        openFile.mockRestore();
        await harness.commit(() => {
            useDirectoryStore.setState({ currentDirectory: previousDirectory });
            view.dispose();
        });
        await harness.dispose();
    }
});

test('image keeps its loading, loaded and failed thumbnail without adding a click action', async () => {
    const harness = new ParityHarness(sessionID);
    const view = createNativeAssistantMessage(input([image]), await harness.render(<MessageFilesDisplay files={[image]} />));
    try {
        await harness.commit(() => harness.native.append(view.element));
        const react = grid(document);
        const native = grid(harness.native);
        expect(gridHtml(native)).toBe(gridHtml(react));
        expect(native.querySelector('button')).toBeNull();
        expect(harness.hub.getSnapshot().filter(({ node }) => native.contains(node))).toHaveLength(1);
        for (const event of ['load', 'error']) {
            await act(async () => {
                for (const root of [react, native]) root.querySelector('img')?.dispatchEvent(new Event(event));
            });
            expect(gridHtml(native)).toBe(gridHtml(react));
        }
        expect(native.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe("Image couldn't load");
    } finally {
        await harness.commit(view.dispose);
        await harness.dispose();
    }
});

test('only the last slice draws files and unchanged tiles keep their focus and preview opener', async () => {
    const harness = new ParityHarness(sessionID);
    const context = await harness.render();
    const value = input([pdf, incomplete]);
    const boundary = { partId: 'text', offset: 10 };
    const view = createNativeAssistantMessage({ ...value, slice: { index: 0, count: 2, to: boundary } }, context);
    try {
        await harness.commit(() => harness.native.append(view.element));
        expect(harness.native.querySelector(gridSelector)).toBeNull();
        const last = { ...value, slice: { index: 1, count: 2, from: boundary } };
        await harness.commit(() => view.update(last, context));
        const opener = tile(harness.native, 'report.pdf');
        await act(async () => opener.focus());
        await harness.commit(() => view.update({ ...last, message: { ...last.message, parts: [{ ...pdf }, text, { ...incomplete }] } }, context));
        expect(document.activeElement === opener).toBe(true);
        await act(async () => tile(harness.native, 'Unnamed file').click());
        expect(harness.hub.getOverlaySnapshot()).toHaveLength(0);
        await act(async () => opener.click());
        expect(harness.hub.getOverlaySnapshot()).toHaveLength(1);
        expect(document.querySelector('[role="dialog"]')?.textContent).toContain('report.pdf');
        expect(harness.hub.getSnapshot().filter(({ node }) => node.contains(opener))).toHaveLength(0);
        await harness.commit(() => view.update(input([]), context));
        expect(harness.native.querySelector(gridSelector)).toBeNull();
        await harness.commit(view.dispose);
        expect(harness.hub.getOverlaySnapshot()).toHaveLength(0);
    } finally {
        await harness.commit(view.dispose);
        await harness.dispose();
    }
});
