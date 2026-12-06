import { changeAutoSlotClaim } from "@/lib/locations/nodes-api"
import { upstreamKeyOf } from "@/lib/locations/location"
import { normalizePath } from "@/lib/pathNormalization"
import { isAutoModel } from "@/lib/routing/autoModel"
import { draftSessionMetadata } from "./draft-session-metadata"
import { createSession, deleteSession, type SessionCreateSelection } from "./session-actions"
import type { NewSessionDraftState } from "./session-ui-store"

export type DraftSessionSelection = {
  providerID: string
  modelID: string
  agent?: string
  variant?: string | null
}

export const trimAgent = (agent: string | undefined): string | undefined =>
  typeof agent === "string" && agent.trim().length > 0 ? agent.trim() : undefined

export const draftSessionCreateSelection = (selection: DraftSessionSelection): SessionCreateSelection => ({
  model: { providerID: selection.providerID, id: selection.modelID, variant: selection.variant },
  agent: trimAgent(selection.agent),
})

export async function createFirstDraftSession({
  draft, selection, sessionId, directory, createDirectory, runtimeKey, isCurrentRuntime,
}: {
  draft: NewSessionDraftState
  selection: DraftSessionSelection
  sessionId: string
  directory: string
  createDirectory: string | null
  runtimeKey: string
  isCurrentRuntime: () => boolean
}) {
  const { providerID, modelID } = selection
  const target = draft.autoMachineTarget
  const claim = target && target.directory === normalizePath(directory) ? {
    ...target,
    model: isAutoModel(providerID, modelID) ? null : `${providerID}/${modelID}`,
    sessionId,
  } : null
  if (!isCurrentRuntime()) throw new Error("Message was not sent because the runtime changed.")
  if (claim) {
    if (!createDirectory || upstreamKeyOf(createDirectory) !== upstreamKeyOf(directory)) throw new Error("The Auto target changed before the session could be created.")
    await changeAutoSlotClaim(claim)
  }
  try {
    const created = await createSession(draft.title, createDirectory, draftSessionMetadata(draft), undefined,
      draftSessionCreateSelection(selection), "preserve", sessionId, runtimeKey)
    if (!created?.id) throw new Error("Failed to create session")
    if (created.id !== sessionId) {
      console.error("[session-ui-store] the server created the session under another id", { requested: sessionId, created: created.id })
      void deleteSession(created.id).catch(() => undefined)
      throw new Error("Failed to create session")
    }
    return created
  } catch (error) {
    if (claim && isCurrentRuntime()) void changeAutoSlotClaim({ ...claim, release: true }).catch(() => undefined)
    throw error
  }
}
