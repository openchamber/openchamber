import { resolvePinnedComposerSelection } from "@/components/chat/pinnedComposerSelection";
import { carryColumnLevelToAgent } from "@/components/chat/columnAgentLevel";
import { modelForSpaceOffer, spaceOfferAllows, useSpaceModelOffer } from "@/lib/spaces/space-model-offer";
import { useModelLists } from "@/hooks/useModelLists";
import { useOpenCodeReadiness } from "@/hooks/useOpenCodeReadiness";
import { useProviderModelVisibility } from "@/hooks/useProviderModelVisibility";
import type { BtwSelection } from "@/stores/useBtwStore";
import { filterVisibleAgents } from "@/stores/useAgentsStore";
import { selectConfigAgentsForDirectory, selectProvidersForDirectory, useConfigStore } from "@/stores/useConfigStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useSelectionStore } from "@/sync/selection-store";
import { isSessionModelChosen } from "@/sync/session-selection";
import { useEffect, useMemo } from "react";

import { useHook } from "../../state/hooks/use-hook";
import type { ComposerChoices, StorePicks } from "./composer-choices";

export function createPinnedSelection(sessionId: () => string | null, directory: () => string) {
  const shown = useHook((): BtwSelection => {
    const id = sessionId();
    const folder = directory() || null;
    const record = useGlobalSessionsStore((state) => (id ? state.entityById.get(id) : undefined));
    const savedAgent = useSelectionStore((state) => (id ? state.sessionAgentSelections.get(id) ?? null : null));
    const savedModel = useSelectionStore((state) => (id ? state.sessionModelSelections.get(id) ?? null : null));
    const pickedModel = useSelectionStore((state) => (id ? state.getSessionModelPick(id) : null));
    const own = { savedAgent, savedModel, pickedModel, record };
    const { agent, model } = resolvePinnedComposerSelection({ ...own, savedVariant: undefined });
    const savedVariant = useSelectionStore((state) => (id && agent && model
      ? state.getAgentModelVariantForSession(id, agent, model.providerId, model.modelId)
      : undefined));
    const target = useMemo(() => (id && folder ? { requestId: null, directory: folder } : null), [id, folder]);
    const offer = useSpaceModelOffer(target);
    const catalog = useConfigStore((state) => selectProvidersForDirectory(state, folder));
    const replacement = model && !spaceOfferAllows(offer, model.providerId) ? modelForSpaceOffer(offer, catalog) : null;
    return replacement
      ? { agent, model: { providerId: replacement.providerId, modelId: replacement.modelId }, variant: undefined }
      : resolvePinnedComposerSelection({ ...own, savedVariant });
  });
  return () => shown();
}

export function createPinnedCatalog(directory: () => string) {
  return useHook(() => {
    const folder = directory() || undefined;
    const models = useOpenCodeReadiness("models", folder);
    const agentsReadiness = useOpenCodeReadiness("agents", folder);
    const listed = useConfigStore((state) => selectConfigAgentsForDirectory(state, folder));
    const agents = useMemo(() => filterVisibleAgents(listed), [listed]);
    const { hiddenModels } = useProviderModelVisibility(folder ?? null);
    const lists = useModelLists(folder, hiddenModels);
    useEffect(() => {
      const { loadProviders, loadAgents } = useConfigStore.getState();
      if (!models.isLoaded) void loadProviders({ directory: folder, source: "ModelControls:column" });
      if (!agentsReadiness.isLoaded) void loadAgents({ directory: folder, source: "ModelControls:column" });
    }, [folder, models.isLoaded, agentsReadiness.isLoaded]);
    return { folder, models, agentsReadiness, listed, agents, hiddenModels, lists };
  });
}

export type PinnedSelection = ReturnType<typeof createPinnedSelection>;

export function pinnedChoices(base: ComposerChoices, selection: PinnedSelection): ComposerChoices {
  const settlements = new Map<string, () => void>();
  let revision = 0;
  const shown = (): StorePicks => {
    const { agent, model, variant } = selection();
    return { agent: agent ?? null, model: model ? `${model.providerId}/${model.modelId}` : null, variant: variant ?? null };
  };
  return {
    ...base,
    shown,
    modelPicked: () => Boolean(selection().model),
    picks: (sessionId) => {
      const next = ++revision;
      const { agent, model, variant } = selection();
      const selections = useSelectionStore.getState();
      const agentPicked = Boolean(sessionId && agent && selections.getSessionAgentPick(sessionId) === agent);
      const modelPicked = Boolean(sessionId && model && isSessionModelChosen(sessionId, model.providerId, model.modelId));
      if (!sessionId || !model || (!agentPicked && !modelPicked)) return { agent: null, model: null, variant: null, revision: next };
      settlements.set(`${sessionId}\n${next}`, selections.captureSessionSelectionSentSettlement(sessionId, model.providerId, model.modelId, agent, variant));
      return { ...shown(), revision: next };
    },
    sent: (sessionId, sentRevision) => {
      const key = `${sessionId}\n${sentRevision}`;
      settlements.get(key)?.();
      settlements.delete(key);
    },
  };
}

export function pickPinnedAgent(sessionId: string, agentName: string, selection: PinnedSelection): void {
  const { model, variant } = selection();
  useSelectionStore.getState().pickSessionAgent(sessionId, agentName);
  if (model) carryColumnLevelToAgent(sessionId, agentName, model, variant, { fillUnremembered: false });
}
