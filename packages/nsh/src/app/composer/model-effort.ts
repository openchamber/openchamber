import { effect, untracked } from "nsh";

import { effortMemoryKey, resolveEffortChoice, resolveEffortForModelSelection, type EffortChoice } from "@/lib/modelEfforts";
import { listModelVariantIds } from "@/lib/modelVariants";
import { selectIsModelMissingFromCatalog, useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSelectionStore } from "@/sync/selection-store";

import { select } from "../../state/bind";

export function variantsOf(providerId: string, modelId: string): string[] {
  const model = useConfigStore.getState().providers.find((provider) => provider.id === providerId)?.models.find((entry) => entry.id === modelId);
  return listModelVariantIds(model?.variants ?? null);
}

function inheritedEffort(providerId: string, modelId: string, agentName?: string | null): EffortChoice {
  const variants = variantsOf(providerId, modelId);
  if (variants.length === 0) return undefined;
  const config = useConfigStore.getState();
  const { inherited, override } = config.currentVariantSelection;
  const shown = config.currentProviderId === providerId && config.currentModelId === modelId
    ? inherited !== undefined ? inherited : override === null || override === undefined ? config.currentVariant : undefined
    : undefined;
  return resolveEffortChoice([resolveEffortForModelSelection({
    providerID: providerId,
    modelID: modelId,
    variants,
    agents: config.agents,
    agentName: agentName ?? config.currentAgentName,
    configuredVariant: config.getDefaultVariantForModel(providerId, modelId),
    rememberedEffort: useUIStore.getState().lastUsedEfforts?.[effortMemoryKey(providerId, modelId)],
  }), shown], variants);
}

export function commitEffort(sessionId: string | null, providerId: string, modelId: string, variant: EffortChoice, agentName?: string | null): void {
  const config = useConfigStore.getState();
  if (variantsOf(providerId, modelId).length === 0) {
    config.setCurrentVariant(undefined);
    return;
  }
  config.setCurrentVariantOverride(variant, inheritedEffort(providerId, modelId, agentName));
  useUIStore.getState().addRecentEffort(providerId, modelId, variant ?? undefined);
  const agent = agentName ?? config.currentAgentName;
  if (sessionId && agent) useSelectionStore.getState().saveAgentModelVariantForSession(sessionId, agent, providerId, modelId, variant);
}

export function followModelEffort(sessionId: () => string | null): void {
  const shown = select(useConfigStore, (state) => [
    state.currentAgentName, state.currentProviderId, state.currentModelId, state.currentVariant,
    state.currentVariantSelection, state.providers, state.agents, state.providersLoaded,
    state.settingsDefaultModel, state.settingsDefaultVariant,
  ], (previous, next) => previous.every((value, index) => Object.is(value, next[index])));
  const remembered = select(useUIStore, (state) => state.lastUsedEfforts);
  const picks = select(useSelectionStore, (state) => state.agentModelVariantSelections);
  effect(() => {
    shown();
    remembered();
    picks();
    const session = sessionId();
    untracked(() => {
      const config = useConfigStore.getState();
      const { currentAgentName: agent, currentProviderId: providerId, currentModelId: modelId } = config;
      if (!agent || selectIsModelMissingFromCatalog(config, undefined, providerId, modelId)) return;
      if (!providerId || !modelId) {
        if (config.providersLoaded) config.setCurrentVariant(undefined);
        return;
      }
      const variants = variantsOf(providerId, modelId);
      if (variants.length === 0) {
        if (config.providersLoaded) config.setCurrentVariant(undefined);
        return;
      }
      const inherited = inheritedEffort(providerId, modelId);
      const { override } = config.currentVariantSelection;
      const current = override === null ? undefined : override ?? config.currentVariant;
      if (current && !variants.includes(current)) {
        config.setCurrentVariantOverride(undefined, inherited);
        return;
      }
      if (!session) {
        if (override === undefined) config.setCurrentVariantOverride(undefined, inherited);
        return;
      }
      const saved = useSelectionStore.getState().getAgentModelVariantForSession(session, agent, providerId, modelId);
      if (saved && variants.includes(saved)) config.setCurrentVariantOverride(saved, inherited);
      else config.setCurrentVariantOverride(saved === null || override === null ? null : undefined, inherited);
    });
  });
}
