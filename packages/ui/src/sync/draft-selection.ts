import { getChatsRoot } from "@/lib/chatDirectories"
import { normalizePath } from "@/lib/pathNormalization"
import { subscribeRuntimeEndpointWillChange } from "@/lib/runtime-switch"
import { toConfigDirectoryKey } from "@/stores/config/directories"
import type { PickedSelection } from "@/stores/config/types"
import { useConfigStore } from "@/stores/useConfigStore"
import { useDirectoryStore } from "@/stores/useDirectoryStore"
import { useProjectsStore } from "@/stores/useProjectsStore"
import { flushDeferredStorage } from "@/stores/utils/safeStorage"
import { useSelectionStore } from "./selection-store"
import type { NewSessionDraftState } from "./session-ui-store"

export const resolveDraftConfigDirectory = (
  draft: NewSessionDraftState,
  project: { path?: string | null } | null | undefined,
): string | null => normalizePath(draft.directoryOverride ?? null)
  ?? normalizePath(project?.path ?? null)
  ?? (draft.target === "chat" ? normalizePath(draft.preparedChatDirectory ?? null) ?? getChatsRoot() : null)

const draftTarget = (draft: NewSessionDraftState): string | null => resolveDraftConfigDirectory(
  { ...draft, preparedChatDirectory: null },
  useProjectsStore.getState().projects.find((project) => project.id === draft.selectedProjectId),
)

const draftStartFolder = (draft: NewSessionDraftState): string | null => (
  draft.worktreeStartDirectory?.worktreeRoot === draftTarget(draft) ? draft.worktreeStartDirectory?.directory ?? null : null
)

export const enterDraftDirectory = (directory: string): void => {
  const { currentDirectory, setDirectory } = useDirectoryStore.getState()
  if (directory !== currentDirectory) setDirectory(directory)
}

const readPickedSelection = (): PickedSelection | null => {
  const {
    currentProviderId, currentModelId, currentVariant, currentVariantSelection,
    currentAgentName, selectionSource, agentSelectionSource,
  } = useConfigStore.getState()
  const picked = selectionSource === "manual" || agentSelectionSource === "manual" || currentVariantSelection.override !== undefined
  if (!picked || !currentProviderId || !currentModelId) return null
  return {
    currentProviderId, currentModelId, currentVariant, currentVariantSelection,
    currentAgentName, selectionSource, agentSelectionSource,
  }
}

export const activateKeepingPick = (activate: () => Promise<void>, applyDefaults: () => void): Promise<void> => {
  const picked = readPickedSelection()
  const activated = activate()
  if (picked) useConfigStore.getState().restoreSelection(picked)
  else applyDefaults()
  return activated
}

export const leaveDraftSelection = (draft: NewSessionDraftState): void => {
  const { workDraftId } = draft
  if (!draft.open || !workDraftId) return
  const directory = draftStartFolder(draft) ?? draftTarget(draft)
  if (directory && useConfigStore.getState().activeDirectoryKey !== toConfigDirectoryKey(directory)) return
  const picked = readPickedSelection()
  useSelectionStore.getState().saveDraftSelection(workDraftId, picked && {
    providerId: picked.currentProviderId,
    modelId: picked.currentModelId,
    modelPicked: picked.selectionSource === "manual",
    agent: picked.currentAgentName,
    agentPicked: picked.agentSelectionSource === "manual",
    variant: picked.currentVariantSelection.override,
    inheritedVariant: picked.currentVariantSelection.inherited,
  })
}

export const restoreDraftSelection = (workDraftId: string): boolean => {
  const saved = useSelectionStore.getState().getDraftSelection(workDraftId)
  if (!saved) return false
  const { variant: override, inheritedVariant: inherited } = saved
  useConfigStore.getState().restoreSelection({
    currentProviderId: saved.providerId,
    currentModelId: saved.modelId,
    currentVariant: (override === undefined ? inherited : override) ?? undefined,
    currentVariantSelection: { override, inherited },
    currentAgentName: saved.agent,
    selectionSource: saved.modelPicked ? "manual" : "auto",
    agentSelectionSource: saved.agentPicked ? "manual" : "auto",
  })
  return true
}

export const resumeDraftSelection = (draft: NewSessionDraftState): void => {
  if (!draft.open || !draft.workDraftId) return
  const directory = draft.target === "chat" ? draftTarget(draft) : draftStartFolder(draft)
  if (directory) void useConfigStore.getState().activateDirectory(directory)
  restoreDraftSelection(draft.workDraftId)
}

export const rememberDraftSelectionOnLeave = (readDraft: () => NewSessionDraftState): void => {
  subscribeRuntimeEndpointWillChange(() => leaveDraftSelection(readDraft()))
  globalThis.window?.addEventListener?.("pagehide", () => {
    leaveDraftSelection(readDraft())
    flushDeferredStorage()
  })
}
