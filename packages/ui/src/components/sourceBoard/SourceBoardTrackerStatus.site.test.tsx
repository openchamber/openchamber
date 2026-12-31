import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import type { TrackerItemSummary, TrackerWorkflowState } from '@/lib/api/types';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
    window: browser, document: browser.document, navigator: browser.navigator, localStorage: browser.localStorage,
    Element: browser.Element, HTMLElement: browser.HTMLElement, Node: browser.Node,
    Event: browser.Event, CustomEvent: browser.CustomEvent, KeyboardEvent: browser.KeyboardEvent, MouseEvent: browser.MouseEvent,
    MutationObserver: browser.MutationObserver, ResizeObserver: browser.ResizeObserver,
    getComputedStyle: browser.getComputedStyle.bind(browser), requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
    cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser), IS_REACT_ACT_ENVIRONMENT: true,
});
// The stores these modules load on import ask the runtime for data; those answers do not matter here.
globalThis.fetch = Object.assign(() => new Promise<Response>(() => {}), globalThis.fetch);

const states: TrackerWorkflowState[] = [
    { id: 's-progress', name: 'In Progress', category: 'in-progress', position: 1 },
    { id: 's-done', name: 'Done', category: 'done', position: 0 },
];
const stateReads: Array<{ containerId: string; instance: string | undefined }> = [];
const stateWrites: Array<{ id: string; stateId: string; instance?: string }> = [];

const item = (instance?: string, provider = 'ext-jira'): TrackerItemSummary => {
    const summary: TrackerItemSummary = {
        provider,
        id: 'uuid-1',
        identifier: 'ENG-12',
        title: 'Broken login',
        url: 'https://linear.app/openchamber/issue/ENG-12',
        state: { id: 's-progress', name: 'In Progress', category: 'in-progress' },
        container: { id: 'team-eng', key: 'ENG', name: 'Engineering' },
    };
    if (instance) summary.instance = instance;
    return summary;
};

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
    root = createRoot(host = document.createElement('div'));
    document.body.append(host);
    stateReads.length = 0;
    stateWrites.length = 0;
});

afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
});

const show = async (summary: TrackerItemSummary, onChanged: () => void) => {
    const [{ I18nProvider }, { RuntimeAPIContext }, { createWebAPIs }, { useTrackerRegistry }, { linearLikeTrackerDescriptor }, { SourceBoardTrackerStatus }] = await Promise.all([
        import('@/lib/i18n'),
        import('@/contexts/runtimeAPIContext'),
        import('../../../browser/src/api/index'),
        import('@/lib/trackers/registry'),
        import('@/lib/trackers/descriptor.fixture'),
        import('./SourceBoardTrackerStatus'),
    ]);
    const linear = linearLikeTrackerDescriptor();
    const extension = linearLikeTrackerDescriptor({ id: 'ext-jira', name: 'Jira' });
    useTrackerRegistry.setState({ ordered: [linear, extension], byId: new Map([[linear.id, linear], [extension.id, extension]]), status: 'ready', holdsList: true });
    const apis = createWebAPIs();
    if (!apis.trackers) throw new Error('The web runtime serves trackers');
    const trackers = {
        ...apis.trackers,
        states: async (_provider: string, containerId: string, instance?: string) => {
            stateReads.push({ containerId, instance });
            return { connected: true as const, states };
        },
        updateState: async (_provider: string, input: { id: string; stateId: string; instance?: string }) => {
            stateWrites.push(input);
            return { connected: true as const, item: item(input.instance, summary.provider) };
        },
    };
    await act(async () => {
        root.render(
            <I18nProvider>
                <RuntimeAPIContext.Provider value={{ ...apis, trackers }}>
                    <SourceBoardTrackerStatus item={summary} onChanged={onChanged} />
                </RuntimeAPIContext.Provider>
            </I18nProvider>,
        );
    });
    await act(async () => { await Promise.resolve(); });
};

const pickDone = async () => {
    const done = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find((node) => node.textContent?.trim() === 'Done');
    if (!done) throw new Error('Expected the Done state');
    await act(async () => { done.click(); });
};

describe('SourceBoardTrackerStatus site binding', () => {
    test('reads and writes the workflow state on the item\'s own site', async () => {
        const changed: number[] = [];
        await show(item('https://b.example.com'), () => { changed.push(1); });
        expect(stateReads).toEqual([{ containerId: 'team-eng', instance: 'https://b.example.com' }]);
        const trigger = host.querySelector<HTMLButtonElement>('button');
        if (!trigger) throw new Error('Expected the state menu');
        await act(async () => { trigger.click(); });
        await pickDone();
        expect(stateWrites).toEqual([{ id: 'uuid-1', stateId: 's-done', instance: 'https://b.example.com' }]);
        expect(changed).toHaveLength(1);
    });

    test('a built-in Linear item, which carries no site, still opens its workflow menu and updates', async () => {
        const changed: number[] = [];
        await show(item(undefined, 'linear'), () => { changed.push(1); });
        expect(stateReads).toEqual([{ containerId: 'team-eng', instance: undefined }]);
        const trigger = host.querySelector<HTMLButtonElement>('button');
        if (!trigger) throw new Error('Expected the state menu');
        await act(async () => { trigger.click(); });
        await pickDone();
        expect(stateWrites).toEqual([{ id: 'uuid-1', stateId: 's-done' }]);
        expect(changed).toHaveLength(1);
    });

    test('leaves an extension item without a site read-only instead of asking another site\'s account', async () => {
        await show(item(), () => undefined);
        expect(stateReads).toEqual([]);
        expect(host.querySelector('button')).toBeNull();
        expect(host.textContent).toContain('In Progress');
    });
});
