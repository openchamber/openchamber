import type { PromptAttachment } from "openchamber-native";

import { isAutoModel } from "@/lib/routing/autoModel";
import { selectCatalogLoadedForDirectory, selectConfigAgentsForDirectory, useConfigStore } from "@/stores/useConfigStore";
import { useSelectionStore } from "@/sync/selection-store";
import { findLiveSession } from "@/sync/session-actions";
import { resolveSendSelection } from "@/sync/session-selection";

export type ModelPair = { providerID: string; modelID: string };

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x2000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x2000));
  }
  return btoa(binary);
}

export function filePart(file: PromptAttachment) {
  return {
    type: "file" as const,
    mime: file.mime,
    filename: file.filename,
    url: file.restoredUrl ?? `data:${file.mime};base64,${toBase64(file.bytes)}`,
  };
}

export function splitModel(model: string | null): ModelPair | null {
  const slash = model?.indexOf("/") ?? -1;
  return model && slash > 0 ? { providerID: model.slice(0, slash), modelID: model.slice(slash + 1) } : null;
}

export type SendPicks = { agent: string | null; model: string | null; variant: string | null };

export function pickedSelection({ agent, model, variant }: SendPicks) {
  const picked = splitModel(model);
  return {
    model: picked ? { providerID: picked.providerID, id: picked.modelID, variant } : undefined,
    agent: agent ?? undefined,
  };
}

export function selectionAfterCreate(picks: SendPicks, directory: string) {
  const { model, agent } = pickedSelection(picks);
  const config = useConfigStore.getState();
  const unlisted = agent !== undefined && selectCatalogLoadedForDirectory(config, "agents", directory)
    && !selectConfigAgentsForDirectory(config, directory).some((entry) => entry.id === agent);
  return { model: model && isAutoModel(model.providerID, model.id) ? model : undefined, agent: unlisted ? agent : undefined };
}

export type ShownModel = ModelPair & { variant: string | null };

export function shownSelection(): ShownModel | null {
  const model = currentModel();
  const { currentVariant, currentVariantSelection: { override } } = useConfigStore.getState();
  return model && { ...model, variant: override === null ? null : override ?? currentVariant ?? null };
}

export function sendSelection(input: SendPicks & { sessionId: string; directory: string | null; createdIn?: string; fallback?: ShownModel | null }) {
  if (input.createdIn !== undefined) return selectionAfterCreate(input, input.createdIn);
  const picked = pickedSelection(input), { fallback } = input;
  if (picked.model || !fallback) return picked;
  const recorded = findLiveSession(input.sessionId)?.model;
  if (recorded?.providerID === fallback.providerID && recorded.id === fallback.modelID) return picked;
  return {
    resolveSelection: async () => ({
      model: (await resolveSendSelection(input.sessionId, input.directory ?? undefined, { ...fallback, keepSessionModel: true, shownModelFallback: true })).model,
      agent: picked.agent,
    }),
  };
}

export function sendTarget(model: string | null, shownModel: ModelPair | null): ModelPair | null {
  return splitModel(model) ?? shownModel;
}

export function currentModel(): ModelPair | null {
  const { currentProviderId, currentModelId } = useConfigStore.getState();
  return currentProviderId && currentModelId ? { providerID: currentProviderId, modelID: currentModelId } : null;
}

export function keepSelectionOfNewSession(sessionId: string, { agent, model, variant }: SendPicks): void {
  const picked = splitModel(model);
  if (!picked) return;
  const { providerID, modelID } = picked;
  const config = useConfigStore.getState();
  const selections = useSelectionStore.getState();
  selections.saveSessionModelSelection(sessionId, providerID, modelID);
  const agentName = agent ?? config.currentAgentName;
  if (!agentName) return;
  const shown = config.currentProviderId === providerID && config.currentModelId === modelID && config.currentAgentName === agentName;
  selections.saveSessionAgentSelection(sessionId, agentName);
  if (config.selectionSource === "manual") selections.saveAgentModelForSession(sessionId, agentName, providerID, modelID);
  selections.saveAgentModelVariantForSession(sessionId, agentName, providerID, modelID, shown ? config.currentVariantSelection.override : variant);
}
