import type { StoreApi } from "zustand"
import { isVSCodeRuntime } from "@/lib/desktop"
import { ChildStoreManager, type DirectoryStore } from "./child-store"
import { watchDirectoryFormSnapshot, watchDirectoryPermissionSnapshot } from "./directory-recovery-snapshots"
import { applyGlobalBlockingRequestEvents, indexedBlockingRequestSessionIds, settleAbsentBlockingRequests, useGlobalBlockingRequestsStore, watchListedForms } from "./global-blocking-requests"
import { noteQuestionFormSnapshot, readLiveForms } from "./recoverable-questions"
import { blockingRequestKey } from "./scoped-blocking-requests"
import { opencodeClient } from "@/lib/opencode/client"
import { processVSCodeReconciledPermissionAutoAccept } from "./vscode-permission-auto-accept"
import { toast } from "@/components/ui"
import { permissionToastCopy, showPermissionNeededToast } from "./permission-toast"
import { formatMessage, useI18nStore } from "@/lib/i18n"
import { maybePlayNotificationSound } from "@/lib/notificationSound"
import { captureRuntimeInstance } from "@/lib/runtime-switch"
import { isViewedInCurrentSession } from "./viewed-sessions"
import { detachedChildDirectory } from "./detached-child"
import { sessionReadDirectory } from "./session-read-directory"
import { getFormToastKey, pendingFormToastIds, formToastAction, pendingPermissionToastIds, openRequestFromToast } from "./sync-request-notifications"

const candidateGroups = <T>(groups: Record<string, T[]>, candidateIds: ReadonlySet<string>) => (
  Object.fromEntries(Object.entries(groups).filter(([sessionId]) => candidateIds.has(sessionId)))
)

const mergeCandidateGroups = <T>(current: Record<string, T[]>, grouped: Record<string, T[]>, candidates: readonly string[]) => {
  const merged = { ...current }
  for (const sessionId of candidates) {
    if (grouped[sessionId]) merged[sessionId] = grouped[sessionId]
    else delete merged[sessionId]
  }
  return merged
}

type ResyncOptions = { includePermissions?: boolean; quiet?: boolean; activeSessionIds?: ReadonlySet<string> }

export interface BlockingRequestResyncResult {
  succeeded: boolean
  listedIds: ReadonlySet<string>
}

export async function resyncBlockingRequestsForDirectory(
  directory: string,
  store: StoreApi<DirectoryStore>,
  candidateSessionIds?: string[],
  options?: ResyncOptions,
): Promise<BlockingRequestResyncResult> {
  const before = store.getState()
  const indexed = useGlobalBlockingRequestsStore.getState().bySession
  const candidateIds = new Set<string>(candidateSessionIds ?? [
    ...before.session.map((session) => session.id),
    ...Object.keys(before.message ?? {}),
    ...Object.keys(before.session_status ?? {}),
    ...Object.keys(before.form ?? {}),
    ...Object.keys(before.permission ?? {}),
  ])
  const byListing = new Map<string, string[]>()
  for (const id of candidateIds) {
    if (sessionReadDirectory(id, directory) !== directory) continue
    const ownDirectory = detachedChildDirectory(id, directory)
    const active = (before.session_status?.[id]?.type ?? "idle") !== "idle"
      || Boolean(before.permission?.[id]?.length || before.form?.[id]?.length) || indexed.has(id)
      || Boolean(options?.activeSessionIds?.has(id))
    if (ownDirectory && !active) continue
    const listing = ownDirectory ?? directory
    const ids = byListing.get(listing)
    if (ids) ids.push(id)
    else byListing.set(listing, [id])
  }
  const listedIds = new Set<string>()
  const results = await Promise.all([...byListing].map(async ([listing, ids]) => {
    const listed = await resyncListedRequests(listing, directory, store, ids, options)
    if (listed) for (const id of ids) listedIds.add(id)
    return listed || listing !== directory
  }))
  return { succeeded: results.every(Boolean), listedIds }
}

export async function resyncDetachedChildRequests(directory: string, store: StoreApi<DirectoryStore>) {
  const ids = new Set([...store.getState().session.map((session) => session.id), ...indexedBlockingRequestSessionIds(directory)])
  const result = await resyncBlockingRequestsForDirectory(directory, store, [...ids].filter((id) => detachedChildDirectory(id, directory)), { quiet: true })
  if (result.listedIds.size > 0) {
    store.setState((state) => ({ requestCoverage: new Set([...(state.requestCoverage ?? []), ...result.listedIds]) }))
  }
  return result
}

async function resyncListedRequests(
  listing: string,
  directory: string,
  store: StoreApi<DirectoryStore>,
  candidates: string[],
  options?: ResyncOptions,
) {
  const isCurrentRuntime = captureRuntimeInstance()
  const before = store.getState()
  const indexedBefore = useGlobalBlockingRequestsStore.getState().bySession
  const candidateIds = new Set(candidates)
  let succeeded = true

  const forms = watchDirectoryFormSnapshot(store)
  try {
    const reviveListedForms = watchListedForms(listing)
    const applied = await readLiveForms(() => opencodeClient.listPendingForms({ directories: [listing] }), (liveForms, isRemoved) => {
      if (!isCurrentRuntime()) return false
      noteQuestionFormSnapshot(listing, liveForms)
      const grouped = candidateGroups(forms.reconcile(liveForms, isRemoved), candidateIds)

      for (const [sessionId, sessionForms] of Object.entries(grouped)) {
        const knownIds = new Set((before.form[sessionId] ?? []).map((item) => item.id))
        const isViewed = options?.quiet || isViewedInCurrentSession(directory, sessionId)
        if (isViewed) continue
        for (const form of sessionForms) {
          if (knownIds.has(form.id)) continue
          const toastKey = getFormToastKey(sessionId, form.id)
          if (!toastKey || pendingFormToastIds.has(toastKey)) continue
          pendingFormToastIds.add(toastKey)
          toast.info(form.title, {
            id: `form-${toastKey}`,
            description: formatMessage(useI18nStore.getState().dictionary, "layout.notifications.questionFallback"),
            source: "question",
            session: sessionId,
            directory,
            actionRecord: { type: "open-session", sessionId, directory },
            dedupeKey: `form:${toastKey}`,
            action: formToastAction(sessionId, directory, form.id),
          })
          maybePlayNotificationSound("question", { viewingSession: false })
        }
      }

      store.setState((state: DirectoryStore) => ({ form: mergeCandidateGroups(state.form, grouped, candidates) }))
      settleAbsentBlockingRequests(listing, "forms", candidates, indexedBefore, grouped)
      reviveListedForms(liveForms)
      if (listing !== directory) {
        reviveListedForms(Object.values(grouped).flat(), true)
      }
      return true
    })
    if (!applied) return false
  } catch {
    succeeded = false
  } finally {
    forms.stop()
  }

  if (options?.includePermissions === false) return succeeded

  const permissions = watchDirectoryPermissionSnapshot(store)
  try {
    const listed = await opencodeClient.listPendingPermissions({ directories: [listing] })
    if (!isCurrentRuntime()) return false
    const pending = listed.filter((permission) => candidateIds.has(permission.sessionID) && !permissions.answered(permission))

    const accepted = new Set<string>()
    if (isVSCodeRuntime()) {
      await Promise.all(pending.map(async (permission) => {
        if (await processVSCodeReconciledPermissionAutoAccept(permission, directory)) accepted.add(blockingRequestKey(permission.sessionID, permission.id))
      }))
      if (!isCurrentRuntime()) return false
    }

    const grouped = candidateGroups(
      permissions.reconcile(pending, (permission) => accepted.has(blockingRequestKey(permission.sessionID, permission.id))),
      candidateIds,
    )

    for (const [sessionId, sessionPermissions] of Object.entries(grouped)) {
      const knownIds = new Set((before.permission[sessionId] ?? []).map((item) => item.id))
      const isViewed = options?.quiet || isViewedInCurrentSession(directory, sessionId)
      if (isViewed) continue
      for (const permission of sessionPermissions) {
        if (knownIds.has(permission.id)) continue
        if (showPermissionNeededToast({
          permission,
          directory,
          isViewed,
          pendingIds: pendingPermissionToastIds,
          ...permissionToastCopy(),
          show: (title, options) => toast.info(title, options),
          openSession: openRequestFromToast,
        })) {
          maybePlayNotificationSound("permission", { viewingSession: isViewed })
        }
      }
    }

    store.setState((state: DirectoryStore) => ({ permission: mergeCandidateGroups(state.permission, grouped, candidates) }))
    settleAbsentBlockingRequests(listing, "permissions", candidates, indexedBefore, grouped)
    if (listing !== directory) {
      applyGlobalBlockingRequestEvents(listing, Object.values(grouped).flat().map((properties) => ({ type: "permission.asked", properties })))
    }
  } catch {
    succeeded = false
  } finally {
    permissions.stop()
  }
  return succeeded
}

export async function resyncBlockingRequestsForActiveDirectory(
  directory: string,
  childStores: ChildStoreManager,
) {
  const store = childStores.getChild(directory)
  if (!store) return
  await resyncBlockingRequestsForDirectory(directory, store)
}
