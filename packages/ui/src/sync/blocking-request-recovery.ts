import type { StoreApi } from "zustand"
import type { FormRequest, PermissionRequest } from "@/lib/opencode/model"
import { isVSCodeRuntime } from "@/lib/desktop"
import { ChildStoreManager, type DirectoryStore } from "./child-store"
import { watchDirectoryPermissionReplies } from "./directory-recovery-snapshots"
import { applyGlobalBlockingRequestEvents, indexedBlockingRequestSessionIds, settleAbsentBlockingRequests, useGlobalBlockingRequestsStore } from "./global-blocking-requests"
import { noteQuestionFormSnapshot, readLiveForms } from "./recoverable-questions"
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

const requestSignature = (items: Array<{ id: string }> | undefined): string => {
  if (!items || items.length === 0) return ""
  return items
    .map((item) => item.id)
    .sort(cmp)
    .join("|")
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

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

  try {
    const beforeSignatures = new Map(
      candidates.map((sessionId) => [sessionId, requestSignature(before.form[sessionId])]),
    )
    const applied = await readLiveForms(() => opencodeClient.listPendingForms({ directories: [listing] }), (liveForms) => {
      if (!isCurrentRuntime()) return false
      noteQuestionFormSnapshot(listing, liveForms)
      const grouped: Record<string, FormRequest[]> = {}
      for (const form of liveForms) {
        if (!form?.id || !form.sessionID) continue
        if (!candidateIds.has(form.sessionID)) continue
        const list = grouped[form.sessionID]
        if (list) list.push(form)
        else grouped[form.sessionID] = [form]
      }
      for (const sessionId of Object.keys(grouped)) {
        grouped[sessionId].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      }

      for (const [sessionId, forms] of Object.entries(grouped)) {
        const knownIds = new Set((before.form[sessionId] ?? []).map((item) => item.id))
        const isViewed = options?.quiet || isViewedInCurrentSession(directory, sessionId)
        if (isViewed) continue
        for (const form of forms) {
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

      store.setState((state: DirectoryStore) => {
        const merged = { ...state.form }
        for (const [sessionId, forms] of Object.entries(grouped)) {
          merged[sessionId] = forms
        }
        for (const sessionId of candidates) {
          if (grouped[sessionId]) continue
          const beforeSignature = beforeSignatures.get(sessionId) ?? ""
          const currentSignature = requestSignature(state.form[sessionId])
          if (currentSignature !== beforeSignature) continue
          delete merged[sessionId]
        }
        return { form: merged }
      })
      settleAbsentBlockingRequests(listing, "forms", candidates, indexedBefore, grouped)
      if (listing !== directory) {
        applyGlobalBlockingRequestEvents(listing, Object.values(grouped).flat().map((form) => ({ type: "form.created", properties: { form } })))
      }
      return true
    })
    if (!applied) return false
  } catch {
    succeeded = false
  }

  if (options?.includePermissions === false) return succeeded

  const replies = watchDirectoryPermissionReplies(store)
  try {
    const beforeSignatures = new Map(
      candidates.map((sessionId) => [sessionId, requestSignature(before.permission[sessionId])]),
    )
    const pendingPermissions = await opencodeClient.listPendingPermissions({ directories: [listing] })
    if (!isCurrentRuntime()) return false
    const grouped: Record<string, PermissionRequest[]> = {}
    for (const permission of pendingPermissions) {
      if (!permission?.id || !permission.sessionID) continue
      if (!candidateIds.has(permission.sessionID) || replies.has(permission)) continue
      const list = grouped[permission.sessionID]
      if (list) list.push(permission)
      else grouped[permission.sessionID] = [permission]
    }
    for (const sessionId of Object.keys(grouped)) {
      grouped[sessionId].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    }

    if (isVSCodeRuntime()) {
      const acceptedIdsBySession = new Map<string, Set<string>>()
      await Promise.all(Object.entries(grouped).flatMap(([sessionId, permissions]) =>
        permissions.map(async (permission) => {
          if (!(await processVSCodeReconciledPermissionAutoAccept(permission, directory))) return
          const accepted = acceptedIdsBySession.get(sessionId) ?? new Set<string>()
          accepted.add(permission.id)
          acceptedIdsBySession.set(sessionId, accepted)
        }),
      ))

      if (!isCurrentRuntime()) return false
      for (const [sessionId, permissions] of Object.entries(grouped)) {
        const acceptedIds = acceptedIdsBySession.get(sessionId)
        const remaining = permissions.filter((permission) => !acceptedIds?.has(permission.id) && !replies.has(permission))
        if (remaining.length > 0) grouped[sessionId] = remaining
        else delete grouped[sessionId]
      }
    }

    for (const [sessionId, permissions] of Object.entries(grouped)) {
      const knownIds = new Set((before.permission[sessionId] ?? []).map((item) => item.id))
      const isViewed = options?.quiet || isViewedInCurrentSession(directory, sessionId)
      if (isViewed) continue
      for (const permission of permissions) {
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

    store.setState((state: DirectoryStore) => {
      const merged = { ...state.permission }
      for (const [sessionId, permissions] of Object.entries(grouped)) {
        merged[sessionId] = permissions
      }
      for (const sessionId of candidates) {
        if (grouped[sessionId]) continue
        const beforeSignature = beforeSignatures.get(sessionId) ?? ""
        const currentSignature = requestSignature(state.permission[sessionId])
        if (currentSignature !== beforeSignature) continue
        delete merged[sessionId]
      }
      return { permission: merged }
    })
    settleAbsentBlockingRequests(listing, "permissions", candidates, indexedBefore, grouped)
    if (listing !== directory) {
      applyGlobalBlockingRequestEvents(listing, Object.values(grouped).flat().map((properties) => ({ type: "permission.asked", properties })))
    }
  } catch {
    succeeded = false
  } finally {
    replies.stop()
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
