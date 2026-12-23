import React, { act } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { createRoot, type Root } from 'react-dom/client';

import type { Agent } from '@/lib/opencode/model';
import { I18nProvider } from '@/lib/i18n';
import { useI18nStore } from '@/lib/i18n/store';
import { useConfigStore } from '@/stores/useConfigStore';
import { createEmptyDirectoryScopedConfig } from '@/stores/config/directorySnapshots';
import { ChatColumnSessionContext } from '../../chatColumnSession';
import { installDom, type TestDom } from '../../engine/native/testing/dom';

const agent = (name: string, displayName: string, native = false): Agent => ({
    id: name, name, displayName, native, mode: 'primary', hidden: false,
    request: { settings: {}, headers: {}, body: {} }, permissions: [],
});

const config = useConfigStore.getState();
const catalog = [agent('build', 'Race Engineer', true), agent('reviewer', 'Code Reviewer')];

let dom: TestDom;
let AssistantTurnFooter: typeof import('./AssistantTurnFooter')['AssistantTurnFooter'];
let root: Root | undefined;
let container: HTMLDivElement | undefined;

beforeAll(async () => {
    dom = installDom();
    ({ AssistantTurnFooter } = await import('./AssistantTurnFooter'));
});

afterAll(async () => {
    await dom.restore();
});

afterEach(async () => {
    await act(async () => { root?.unmount(); });
    container?.remove();
    root = undefined;
    container = undefined;
    useConfigStore.setState(config, true);
    await useI18nStore.getState().setLocale('en');
});

const label = () => container?.querySelector('[data-fact-priority="1"]')?.textContent;

async function renderFooter(agentName: string | undefined, agents = catalog) {
    useConfigStore.setState({ activeDirectoryKey: '/project', agents });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    await act(async () => {
        root?.render(
            <I18nProvider><ChatColumnSessionContext.Provider value={{ sessionId: 'session', directory: '/project' }}>
                <AssistantTurnFooter
                    footerFactsRef={React.createRef<HTMLDivElement>()}
                    footerModelName={undefined}
                    footerProviderID={undefined}
                    footerAgentName={agentName}
                    footerEffortLabel={null}
                    turnDurationText={undefined}
                    footerTimestamp={null}
                    alwaysShowMessageActions={false}
                    isTouchContext={false}
                    actionSheetOpen={false}
                    setActionSheetOpen={() => undefined}
                    actionButtons={null}
                    isMiniChatSurface
                    isLastAssistantInTurn={false}
                    hasStopFinish={false}
                    turnGroupingContext={undefined}
                    footerSheetActions={[]}
                />
            </ChatColumnSessionContext.Provider></I18nProvider>,
        );
    });
    return label();
}

describe('assistant turn footer agent', () => {
    test('names the agent the catalog knows, not its runtime id', async () => {
        expect(await renderFooter('build')).toContain('Race Engineer');
    });

    test('names a second catalog agent by its display name', async () => {
        expect(await renderFooter('reviewer')).toContain('Code Reviewer');
    });

    test('keeps an id the catalog does not hold as written', async () => {
        expect(await renderFooter('incident')).toBe('·incident');
    });

    test('draws nothing without an agent', async () => {
        expect(await renderFooter(undefined)).toBeUndefined();
    });

    test('keeps the built-in translation until the catalog arrives with a custom name', async () => {
        await useI18nStore.getState().setLocale('uk');
        expect(await renderFooter('build', [])).toBe('·Розробка');
        await act(async () => useConfigStore.setState({ agents: catalog }));
        expect(label()).toBe('·Race Engineer');
    });

    test('switching the active project does not relabel a transcript of another one', async () => {
        await renderFooter('build');
        const other = [agent('build', 'Chief Mechanic', true)];
        const own = createEmptyDirectoryScopedConfig([], catalog);
        await act(async () => useConfigStore.setState({ activeDirectoryKey: '/other', agents: other, directoryScoped: { '/project': own } }));
        expect(label()).toBe('·Race Engineer');
        await act(async () => useConfigStore.setState({ directoryScoped: {} }));
        expect(label()).toBe('·build');
    });
});
