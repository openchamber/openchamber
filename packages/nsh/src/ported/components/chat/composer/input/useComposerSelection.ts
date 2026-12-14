import type { useComposerSessionScope } from '@/components/chat/composer/input/useComposerSessionScope';
import type { useComposerEditorState } from './useComposerEditorState';
import type { useComposerColumn } from '@/components/chat/composer/input/useComposerColumn';
import React from 'react';
import { resolveModelMetadata, selectConfigAgentsForDirectory, useConfigStore } from '@/stores/useConfigStore';
import { filterVisibleAgents } from '@/stores/useAgentsStore';
import { useContextStore } from '@/stores/contextStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSelectionStore } from '@/sync/selection-store';
import { btwModelAvailability, resolveBtwSelection } from '@/stores/useBtwStore';
import type { BtwSelection } from '@/stores/useBtwStore';
import { findCatalogModel } from '@/lib/opencode/model';
import { selectAutoReady, useRoutingStore } from '@/stores/useRoutingStore';
import { providersOfSpaceOffer, spaceOfferAllows, useSpaceModelOffer } from '@/lib/spaces/space-model-offer';
import { useComposerFollowsSpace } from '@/lib/spaces/useComposerFollowsSpace';
import { AUTO_PROVIDER_ID } from '@/lib/routing/autoModel';
import { useKeybinds } from '@/hooks/useKeybind';
import { getNextFavoriteModel } from '@/lib/modelRefs';
import { modelVariantNames, nextThinkingVariant } from '@/lib/modelVariants';

const selectRecordedAgent = (agent: string | null | undefined) => agent?.trim() || undefined;

type Dependencies = {
    column: Pick<ReturnType<typeof useComposerColumn>, 'columnPinned' | 'chatColumnSession'>;
    editorState: Pick<ReturnType<typeof useComposerEditorState>, 'composerFormRef'>;
    sessionScope: Pick<ReturnType<typeof useComposerSessionScope>, 'currentSessionId' | 'currentSessionDirectoryForSync' | 'currentDirectory' | 'isBtwActive' | 'btwComposerSessionId' | 'btwSessionId' | 'btwDirectory' | 'sessionAgentPick' | 'btwAgentSelection' | 'btwModelSelection' | 'spaceTarget'>;
    /**
     * Stands for React's `useSessionSelector(id, directory, (session) => session.agent)`
     * (`sync/sync-context.tsx`, which reaches the sync layer's per-event modules). The host reads
     * the session's agent from the native session rows (`Data.sessions()`, `agent`).
     */
    live: { sessionAgent: (sessionId: string, directory: string | undefined) => string | null | undefined };
    /**
     * Stands for React's `usePinnedComposerSelection({ enabled: columnPinned, sessionId, directory })`
     * (`components/chat/pinnedComposerSelection.ts`, which reads the session through
     * `sync/sync-context.tsx`): the pinned column's own agent, model and effort, `null` when the
     * column is not pinned.
     */
    pinnedComposerSelection: BtwSelection | null;
};

// `editorState.composerFormRef` stays in Dependencies so callers pass what React's callers pass;
// NSH never reads it (see isBtwKey).
export function useComposerSelection({
    column, sessionScope, live, pinnedComposerSelection: pinnedSelection,
}: Dependencies) {
    const { columnPinned, chatColumnSession } = column;
    const {
        currentSessionId, currentSessionDirectoryForSync, currentDirectory, isBtwActive, btwComposerSessionId,
        btwSessionId, btwDirectory, sessionAgentPick,
        btwAgentSelection, btwModelSelection, spaceTarget,
    } = sessionScope;

    useComposerFollowsSpace(columnPinned ? null : spaceTarget, currentSessionId ?? null);

    const spaceOffer = useSpaceModelOffer(spaceTarget);

    const pinnedComposerSelection = columnPinned ? pinnedSelection : null;

    const mailboxTarget = columnPinned ? currentSessionId : null;

    const shownSessionId = isBtwActive ? btwComposerSessionId : currentSessionId;

    const configProviderId = useConfigStore((state) => state.currentProviderId);

    const configModelId = useConfigStore((state) => state.currentModelId);

    const configCatalogLoaded = useConfigStore((state) => state.providersLoaded && state.agentsLoaded);

    const currentProviderId = pinnedComposerSelection?.model?.providerId ?? configProviderId;

    const currentModelId = pinnedComposerSelection?.model?.modelId ?? configModelId;

    const modelsMetadata = useConfigStore((state) => state.modelsMetadata);

    const providerCatalog = useConfigStore((state) => state.providers);

    const usableProviders = React.useMemo(() => providersOfSpaceOffer(spaceOffer, providerCatalog), [providerCatalog, spaceOffer]);

    const autoReady = useRoutingStore(selectAutoReady);

    const currentModelMetadata = React.useMemo(
        () => currentProviderId && currentModelId
            ? resolveModelMetadata(modelsMetadata, providerCatalog, currentProviderId, currentModelId)
            : undefined,
        [currentProviderId, currentModelId, modelsMetadata, providerCatalog],
    );

    const configVariant = useConfigStore((state) => state.currentVariant);

    const currentVariant = pinnedComposerSelection ? pinnedComposerSelection.variant ?? undefined : configVariant;

    const currentVariantSelection = useConfigStore((state) => state.currentVariantSelection);

    const configAgentName = useConfigStore((state) => state.currentAgentName);

    const currentAgentName = pinnedComposerSelection?.agent ?? sessionAgentPick ?? configAgentName;

    const setAgent = useConfigStore((state) => state.setAgent);

    const allAgents = useConfigStore((state) => state.agents);

    const agents = React.useMemo(() => filterVisibleAgents(allAgents), [allAgents]);

    const btwSavedVariant = useSelectionStore(React.useCallback(
        (state) => btwComposerSessionId && btwAgentSelection && btwModelSelection
            ? state.getAgentModelVariantForSession(
                btwComposerSessionId,
                btwAgentSelection,
                btwModelSelection.providerId,
                btwModelSelection.modelId,
            )
            : undefined,
        [btwAgentSelection, btwComposerSessionId, btwModelSelection],
    ));

    const btwComposerVariant = pinnedComposerSelection
        ? pinnedComposerSelection.variant
        : currentVariantSelection.override === null ? null : currentVariantSelection.override ?? configVariant;

    const effectiveBtwSelection = React.useMemo(() => resolveBtwSelection({
        agents,
        savedAgent: btwAgentSelection,
        isModelAvailable: btwModelAvailability(usableProviders, autoReady && spaceOfferAllows(spaceOffer, AUTO_PROVIDER_ID)),
        savedModel: btwModelSelection,
        savedVariant: btwSavedVariant,
        composerModel: currentProviderId && currentModelId ? { providerId: currentProviderId, modelId: currentModelId } : null,
        composerVariant: btwComposerVariant,
    }), [agents, autoReady, btwAgentSelection, btwComposerVariant, btwModelSelection, btwSavedVariant, currentModelId, currentProviderId, spaceOffer, usableProviders]);

    const promptSessionId = isBtwActive ? btwSessionId : currentSessionId;
    const promptDirectory = (isBtwActive ? btwDirectory : null) ?? currentSessionDirectoryForSync ?? currentDirectory;
    const recordedAgent = promptSessionId ? selectRecordedAgent(live.sessionAgent(promptSessionId, promptDirectory ?? undefined)) : undefined;
    const pickedAgent = useSelectionStore((state) => promptSessionId ? state.getSessionAgentPick(promptSessionId) : null);
    const savedAgent = useSelectionStore((state) => promptSessionId ? state.getSessionAgentSelection(promptSessionId) : null);
    const selectedAgent = isBtwActive ? effectiveBtwSelection.agent : currentAgentName;
    const promptAgent = selectedAgent?.trim() || (promptSessionId ? savedAgent || configAgentName : undefined);
    const mainPromptSessionId = columnPinned || isBtwActive ? null : promptSessionId;
    const followedAgent = useSelectionStore((state) => mainPromptSessionId ? state.sessionFollowedAgents.get(mainPromptSessionId) : undefined);
    const contextHydrated = useContextStore((state) => state.hasHydrated);
    const agentsLoaded = useConfigStore((state) => state.agentsLoaded);
    const reconcilingAgent = Boolean(mainPromptSessionId && recordedAgent && !pickedAgent && (
        !contextHydrated || followedAgent !== recordedAgent
        || (savedAgent && savedAgent !== promptAgent && (!agentsLoaded || agents.some((agent) => agent.name === savedAgent)))
    ));
    const routedByAuto = (isBtwActive ? effectiveBtwSelection.model?.providerId : currentProviderId) === AUTO_PROVIDER_ID;
    const agentStatusCatalog = useConfigStore((state) => selectConfigAgentsForDirectory(
        state,
        columnPinned ? chatColumnSession?.directory ?? undefined : undefined,
    ));

    React.useEffect(() => {
        const { model, agent, variant } = effectiveBtwSelection;
        if (!isBtwActive || !btwComposerSessionId || !model || !agent) return;
        const selections = useSelectionStore.getState();
        if (selections.getSessionModelSelection(btwComposerSessionId)) return;
        selections.saveSessionAgentSelection(btwComposerSessionId, agent);
        selections.saveSessionModelSelection(btwComposerSessionId, model.providerId, model.modelId);
        selections.saveAgentModelForSession(btwComposerSessionId, agent, model.providerId, model.modelId);
        selections.saveAgentModelVariantForSession(btwComposerSessionId, agent, model.providerId, model.modelId, variant);
    }, [btwComposerSessionId, effectiveBtwSelection, isBtwActive]);

    const [btwModelSelectorOpen, setBtwModelSelectorOpen] = React.useState(false);

    if (!isBtwActive && btwModelSelectorOpen) setBtwModelSelectorOpen(false);

    // React asks the key's DOM target which chat column it came from: a pinned column's composer
    // takes only keys from inside its own column (its form), the main composer only keys from
    // outside every pinned column. NSH delivers keys to its views, not to a DOM target, so no key
    // names a column, React's answer for a key without a target: the main composer takes it and a
    // pinned column's composer does not.
    const isBtwKey = (): boolean => {
        if (columnPinned) return false;
        const ui = useUIStore.getState();
        return !(ui.isSettingsDialogOpen
            || ui.isCommandPaletteOpen
            || ui.isFileContentSearchOpen
            || ui.isHelpDialogOpen
            || ui.isSessionSwitcherOpen
            || ui.isAboutDialogOpen);
    };

    const cycleBtwFavoriteModel = (delta: number): boolean | void => {
        if (!isBtwKey() || !btwComposerSessionId) return false;
        const ui = useUIStore.getState();
        const { model, agent } = effectiveBtwSelection;
        const next = getNextFavoriteModel(
            ui.favoriteModels,
            usableProviders,
            ui.hiddenModels,
            { providerID: model?.providerId ?? '', modelID: model?.modelId ?? '' },
            delta,
        );
        if (!next) return false;
        const selections = useSelectionStore.getState();
        selections.saveSessionModelSelection(btwComposerSessionId, next.providerID, next.modelID);
        if (agent) selections.saveAgentModelForSession(btwComposerSessionId, agent, next.providerID, next.modelID);
        selections.pickSessionModel(btwComposerSessionId, next.providerID, next.modelID);
    };

    const cycleBtwThinkingVariant = (): boolean | void => {
        if (!isBtwKey() || !btwComposerSessionId) return false;
        const { model, agent, variant } = effectiveBtwSelection;
        if (!model || !agent) return false;
        const variants = modelVariantNames(findCatalogModel(providerCatalog.find((provider) => provider.id === model.providerId)?.models, model.modelId));
        if (variants.length === 0) return false;
        useSelectionStore.getState().saveAgentModelVariantForSession(
            btwComposerSessionId,
            agent,
            model.providerId,
            model.modelId,
            nextThinkingVariant(variants, variant),
        );
        useSelectionStore.getState().pickSessionModel(btwComposerSessionId, model.providerId, model.modelId);
    };

    useKeybinds(isBtwActive ? {
        open_model_selector: () => {
            if (!isBtwKey() || !btwComposerSessionId) return false;
            setBtwModelSelectorOpen((open) => !open);
        },
        cycle_thinking_variant: cycleBtwThinkingVariant,
        cycle_favorite_model_forward: () => cycleBtwFavoriteModel(1),
        cycle_favorite_model_backward: () => cycleBtwFavoriteModel(-1),
    } : {});

    return {
        currentProviderId, currentModelId, currentModelMetadata, agents, mailboxTarget, shownSessionId,
        currentAgentName, currentVariant, effectiveBtwSelection, configCatalogLoaded, setAgent,
        btwModelSelectorOpen, setBtwModelSelectorOpen, pinnedComposerSelection,
        agentStatus: { promptAgent, recordedAgent, pickedAgent, reconcilingAgent, routedByAuto, catalog: agentStatusCatalog },
    };
}
