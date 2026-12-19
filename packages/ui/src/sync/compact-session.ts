import { opencodeClient } from "@/lib/opencode/client"
import { isAutoModel } from "@/lib/routing/autoModel"
import { captureRuntimeInstance } from "@/lib/runtime-switch"
import { isSessionModelChosen, resolveSendSelection } from "./session-selection"
import { useSelectionStore } from "./selection-store"

type CompactSelection = {
  providerID: string
  modelID: string
  variant?: string | null
}

export async function compactSession(
  sessionId: string,
  selection: CompactSelection | null,
  directory?: string | null,
  delivery?: { id: string; mode: 'steer' | 'queue'; selection?: 'captured'; requestLeaving?: () => Promise<void> },
): Promise<void> {
  const isCurrentRuntime = captureRuntimeInstance()
  const settleModelPick = !delivery && selection && !isAutoModel(selection.providerID, selection.modelID)
    ? useSelectionStore.getState().captureSessionModelPickSettlement(sessionId, selection.providerID, selection.modelID)
    : undefined
  if (selection && !isAutoModel(selection.providerID, selection.modelID)) {
    const keepSessionModel = delivery?.selection === 'captured'
      ? false
      : !isSessionModelChosen(sessionId, selection.providerID, selection.modelID) && !useSelectionStore.getState().getSessionAgentPick(sessionId)
    const { model } = await resolveSendSelection(sessionId, directory ?? undefined, { ...selection, keepSessionModel })
    if (!isCurrentRuntime()) throw new Error("Compaction was cancelled because the runtime changed.")
    if (model) await opencodeClient.switchSessionModel(sessionId, model, directory)
  }
  if (!isCurrentRuntime()) throw new Error("Compaction was cancelled because the runtime changed.")
  if (delivery?.requestLeaving) {
    await delivery.requestLeaving()
    if (!isCurrentRuntime()) throw new Error("Compaction was cancelled because the runtime changed.")
  }
  await opencodeClient.compactSession(sessionId, directory, delivery ? { id: delivery.id, delivery: delivery.mode } : undefined)
  settleModelPick?.()
}
