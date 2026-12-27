import type { StoreApi } from "zustand"
import { traitsOf } from "@/lib/locations/traits"
import { normalizePath } from "@/lib/pathNormalization"
import { captureRuntimeInstance, getRuntimeKey } from "@/lib/runtime-switch"
import { releasePreparedChatFolder } from "@/lib/unconfirmedSends"
import { useProjectsStore } from "@/stores/useProjectsStore"
import type { NewSessionDraftState, SessionUIState } from "./session-ui-store"

const selectedProjectPath = (draft: NewSessionDraftState) => normalizePath(
  draft.selectedProjectId ? useProjectsStore.getState().projects.find(project => project.id === draft.selectedProjectId)?.path : null,
)

export const resolveActiveProjectDirectory = (draft: NewSessionDraftState) =>
  normalizePath(useProjectsStore.getState().getActiveProject()?.path ?? selectedProjectPath(draft))

export const isRecoverableDraftDirectory = (draft: NewSessionDraftState, directory: string | null): directory is string =>
  Boolean(directory)
  && draft.open
  && draft.preserveDirectoryOverride !== true
  && !traitsOf(directory).foreignDisk
  && !draft.pendingWorktreeRequestId
  && !draft.bootstrapPendingDirectory
  && normalizePath(draft.directoryOverride) === normalizePath(directory)

export const automaticDraftRepairs = new WeakSet<NewSessionDraftState>()

let chatVisit = 0

export function captureChatDraftVisit() {
  const visit = chatVisit
  const runtime = captureRuntimeInstance()
  return () => visit === chatVisit && runtime()
}

export function observeChatTarget(previous: NewSessionDraftState, next: NewSessionDraftState) {
  if (previous.open && previous.target === "chat" && (!next.open || next.target !== "chat"
    || next.draftId !== previous.draftId || next.workDraftId !== previous.workDraftId)) chatVisit++
}

export type DraftHandoff = {
  current: () => boolean
  dispatch: () => void
  select: (id: string, directory: string | null, canSelect: () => boolean) => Promise<boolean>
}

export function watchDraftCreation(
  store: StoreApi<SessionUIState>,
  draft: NewSessionDraftState,
  directory: string | null,
  purpose: "repair" | "create" | "materialize" | "prepare" | "first-send",
  inputCurrent?: () => boolean,
) {
  if (!draft.open) return null
  const original = normalizePath(draft.directoryOverride)
  if (purpose === "create" && (!original || original !== normalizePath(directory))) return null
  const active = isRecoverableDraftDirectory(draft, directory) ? resolveActiveProjectDirectory(draft) : null
  const fallback = active && active !== original ? active : null
  if (purpose === "repair" && !fallback) return null

  const visit = captureRuntimeInstance()
  const targetVisit = chatVisit
  const runtimeKey = getRuntimeKey()
  const project = selectedProjectPath(draft)
  let stale = false
  let repaired = false
  let dispatched = false
  let target = draft
  let prepared = draft.preparedChatDirectory
  let consumed = false
  let reclaimed = false
  const current = (creatingIn?: string | null) => {
    const live = store.getState().newSessionDraft
    if (stale || !visit() || !live.open || live.draftId !== draft.draftId || live.workDraftId !== draft.workDraftId
      || live.target !== draft.target || (fallback && resolveActiveProjectDirectory(live) !== fallback)) return false
    const folder = normalizePath(live.directoryOverride)
    const owner = selectedProjectPath(live)
    if (repaired) return !!fallback && folder === fallback && owner === fallback && !live.pendingWorktreeRequestId
      && !live.bootstrapPendingDirectory && !live.preserveDirectoryOverride && (creatingIn === undefined || normalizePath(creatingIn) === fallback)
    if (draft.target === "chat") {
      if (targetVisit !== chatVisit || inputCurrent?.() === false) return false
      if (consumed) return !reclaimed && !live.preparedChatDirectory && (creatingIn === undefined || creatingIn === prepared)
      if (prepared && live.preparedChatDirectory !== prepared) return false
      prepared = live.preparedChatDirectory
      return true
    }
    if (project ? owner !== project : live.selectedProjectId !== draft.selectedProjectId) return false
    if ((purpose === "materialize" || purpose === "first-send") && target.pendingWorktreeRequestId && !live.pendingWorktreeRequestId) {
      if (!folder || !live.preserveDirectoryOverride) return false
      target = live
    }
    const settled = draft.pendingWorktreeRequestId && !target.pendingWorktreeRequestId
    if (purpose === "first-send") {
      if (live.selectedProjectId !== target.selectedProjectId || live.worktreeStartDirectory?.directory !== target.worktreeStartDirectory?.directory
        || live.worktreeStartDirectory?.worktreeRoot !== target.worktreeStartDirectory?.worktreeRoot) return false
      if (settled && creatingIn !== undefined && normalizePath(creatingIn) !== folder) return false
    }
    return folder === normalizePath(target.directoryOverride)
      && (settled || live.preserveDirectoryOverride === target.preserveDirectoryOverride)
      && live.pendingWorktreeRequestId === target.pendingWorktreeRequestId
      && (!live.bootstrapPendingDirectory || live.bootstrapPendingDirectory === target.bootstrapPendingDirectory)
  }
  stale = !current()
  const stop = store.subscribe(({ newSessionDraft }, previous) => {
    if (consumed && newSessionDraft.preparedChatDirectory === prepared) reclaimed = true
    if (stale || newSessionDraft === previous.newSessionDraft) return
    if (automaticDraftRepairs.has(newSessionDraft)) repaired = true
    stale = !current()
  })
  const consume = (folder: string) => {
    if (consumed || !current() || prepared !== folder) return false
    if (purpose === "materialize") releasePreparedChatFolder(runtimeKey, folder)
    if (!current()) return false
    consumed = true
    return true
  }
  const dispatch = () => {
    if (consumed && prepared && purpose === "first-send") releasePreparedChatFolder(runtimeKey, prepared)
    dispatched = true
  }
  const ownsPrivateFolder = (folder: string) => consumed && !reclaimed && !dispatched && prepared === folder
  const selected = (id: string) => {
    const state = store.getState()
    return visit() && state.currentSessionId === id && !state.newSessionDraft.open && state.newSessionDraft.draftId === draft.draftId
  }
  const handoff = (creatingIn: string | null, transition?: "submitted-draft"): DraftHandoff => ({
    current: () => current(creatingIn),
    dispatch,
    select: async (id, confirmed, canSelect) => {
      if (!canSelect()) return false
      let completed = false
      await store.getState().setCurrentSession(id, confirmed, {
        transition, draftOwner: canSelect, onSelected: () => { completed = true },
      })
      return completed && selected(id)
    },
  })
  return { directory, fallback, current, stop, wasRepaired: () => repaired, handoff, selected, consume, dispatch, ownsPrivateFolder }
}

export type DraftCreation = NonNullable<ReturnType<typeof watchDraftCreation>>
