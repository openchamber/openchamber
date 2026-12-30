import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { OpenCode } from '@opencode/client';
import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import type { Session } from '@/lib/opencode/model';
import type { BtwSelection } from '@/stores/useBtwStore';
import { ChildStoreManager } from '@/sync/child-store';
import { SessionMessageLoader } from '@/sync/session-message-loader';
import { useSelectionStore } from '@/sync/selection-store';
import { SyncRuntimeContext, type SyncRuntime } from '@/sync/sync-runtime-context';
import { resolvePinnedComposerSelection, usePinnedComposerSelection } from './pinnedComposerSelection';

const record = {
    agent: 'build',
    model: { providerID: 'anthropic', id: 'claude', variant: 'high' },
};

// Choosing an effort picks the model it belongs to.
const pickedModel = { providerId: 'anthropic', modelId: 'claude' };

describe('pinned composer selection', () => {
    test('follows the session record when nothing was picked in the composer', () => {
        expect(resolvePinnedComposerSelection({ savedAgent: null, savedModel: null, savedVariant: undefined, record })).toEqual({
            agent: 'build',
            model: { providerId: 'anthropic', modelId: 'claude' },
            variant: 'high',
        });
    });

    test('a pick saved for the session wins over the record', () => {
        expect(resolvePinnedComposerSelection({
            savedAgent: 'plan',
            savedModel: { providerId: 'openai', modelId: 'gpt' },
            pickedModel: { providerId: 'openai', modelId: 'gpt' },
            savedVariant: 'low',
            record,
        })).toEqual({
            agent: 'plan',
            model: { providerId: 'openai', modelId: 'gpt' },
            variant: 'low',
        });
    });

    test('[issue-7456] a saved model that is no pick follows the record, effort included', () => {
        expect(resolvePinnedComposerSelection({
            savedAgent: null,
            savedModel: { providerId: 'openai', modelId: 'gpt' },
            savedVariant: 'low',
            record,
        })).toEqual({ agent: 'build', model: { providerId: 'anthropic', modelId: 'claude' }, variant: 'high' });
    });

    test('an effort saved as Default stays Default instead of the record\'s', () => {
        expect(resolvePinnedComposerSelection({ savedAgent: null, savedModel: null, pickedModel, savedVariant: null, record }).variant).toBeNull();
    });

    test('the record\'s "default" effort is no effort, as the main chat shows it', () => {
        const unset = { ...record, model: { ...record.model, variant: 'default' } };
        expect(resolvePinnedComposerSelection({ savedAgent: null, savedModel: null, savedVariant: undefined, record: unset }).variant).toBeUndefined();
    });

    test('an effort saved as "default" is an explicit Default that still wins over the record', () => {
        expect(resolvePinnedComposerSelection({ savedAgent: null, savedModel: null, pickedModel, savedVariant: 'default', record }).variant).toBeNull();
        expect(resolvePinnedComposerSelection({ savedAgent: null, savedModel: null, pickedModel, savedVariant: ' default ', record }).variant).toBeNull();
    });

    test('a real effort saved for the session wins over the record\'s', () => {
        expect(resolvePinnedComposerSelection({ savedAgent: null, savedModel: null, pickedModel, savedVariant: 'low', record }).variant).toBe('low');
    });

    test('a session without a record or picks has no model of its own', () => {
        expect(resolvePinnedComposerSelection({ savedAgent: null, savedModel: null, savedVariant: undefined, record: undefined })).toEqual({
            agent: undefined,
            model: null,
            variant: undefined,
        });
    });
});

describe('usePinnedComposerSelection record reconciliation', () => {
    const DIR = '/repo';
    const SESSION_ID = 'ses_pinned';
    let dom: ReturnType<typeof installHookTestDom>;
    let root: Root;
    let childStores: ChildStoreManager;
    let latest: BtwSelection | null = null;

    const makeSession = (model: Session['model']): Session => ({
        id: SESSION_ID,
        projectID: 'proj',
        directory: DIR,
        title: 'Pinned',
        cost: 0,
        tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        time: { created: 1, updated: 2 },
        agent: 'build',
        model,
    });

    const setRecord = (model: Session['model']) => {
        const store = childStores.ensureChild(DIR, { bootstrap: false });
        act(() => {
            store.setState({ session: [makeSession(model)] });
        });
    };

    function Probe() {
        latest = usePinnedComposerSelection({ enabled: true, sessionId: SESSION_ID, directory: DIR });
        return null;
    }

    beforeEach(() => {
        dom = installHookTestDom();
        root = createRoot(dom.container);
        latest = null;
        useSelectionStore.setState({
            sessionModelSelections: new Map(),
            sessionPickedModels: new Map(),
            sessionAgentSelections: new Map(),
            sessionPickedAgents: new Map(),
            sessionFollowedAgents: new Map(),
            sessionFollowedModels: new Map(),
            sessionFollowedAgentRevisions: new Map(),
            sessionFollowedModelRevisions: new Map(),
            sessionAgentModelSelections: new Map(),
            agentModelVariantSelections: new Map(),
        });
        childStores = new ChildStoreManager();
        const sdk = OpenCode.make({
            baseUrl: 'https://pinned-composer.test',
            fetch: async () => { throw new Error('Pinned selection test should not issue network requests'); },
        });
        const runtimeKey = 'test';
        const runtime: SyncRuntime = {
            childStores,
            messageLoader: new SessionMessageLoader(childStores, {
                sdk: { getSessionMessages: async () => { throw new Error('Pinned selection test should not load messages'); } },
                runtimeKey,
            }),
            runtimeKey,
            sdk,
            currentDirectory: { get: () => DIR, subscribe: () => () => {} },
        };
        setRecord({ providerID: 'anthropic', id: 'claude-initial', variant: 'high' });
        act(() => {
            root.render(
                React.createElement(SyncRuntimeContext.Provider, { value: runtime }, React.createElement(Probe)),
            );
        });
    });

    afterEach(() => {
        act(() => { root.unmount(); });
        childStores.disposeAll();
        dom.restore();
    });

    test('settles a queued pick once the server record updates and follows a later remote switch', () => {
        expect(latest?.model).toEqual({ providerId: 'anthropic', modelId: 'claude-initial' });

        // User picks model A in the pinned composer and queues a message.
        act(() => {
            useSelectionStore.getState().pickSessionModel(SESSION_ID, 'openai', 'gpt-a');
        });
        expect(latest?.model).toEqual({ providerId: 'openai', modelId: 'gpt-a' });

        // Server auto-sends the queued message: record updates to A, settling the pending pick.
        setRecord({ providerID: 'openai', id: 'gpt-a' });
        expect(useSelectionStore.getState().getSessionModelPick(SESSION_ID)).toBeNull();
        expect(latest?.model).toEqual({ providerId: 'openai', modelId: 'gpt-a' });

        // Another client switches the session to B: pinned composer follows B without reverting to A.
        setRecord({ providerID: 'anthropic', id: 'claude-b', variant: 'low' });
        expect(useSelectionStore.getState().getSessionModelPick(SESSION_ID)).toBeNull();
        expect(latest?.model).toEqual({ providerId: 'anthropic', modelId: 'claude-b' });
        expect(latest?.variant).toBe('low');

        // A new pick made after record B arrived is preserved.
        act(() => {
            useSelectionStore.getState().pickSessionModel(SESSION_ID, 'openai', 'gpt-c');
        });
        expect(latest?.model).toEqual({ providerId: 'openai', modelId: 'gpt-c' });
        expect(useSelectionStore.getState().getSessionModelPick(SESSION_ID)).toEqual({
            providerId: 'openai',
            modelId: 'gpt-c',
        });
    });
});
