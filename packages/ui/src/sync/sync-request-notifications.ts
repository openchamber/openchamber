import { type SyncEvent } from "@/lib/opencode/events"
import type { FormRequest, PermissionRequest } from "@/lib/opencode/model"
import { isVSCodeRuntime } from "@/lib/desktop"
import { ChildStoreManager } from "./child-store"
import { LOCATION_SCOPED_FORM_SESSION_ID } from "./location-scoped-forms"
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import { toast } from "@/components/ui"
import { appendErrorNotification, appendNotification } from "./notification-store"
import { formatMessage, useI18nStore } from "@/lib/i18n"
import { maybePlayNotificationSound } from "@/lib/notificationSound"
import { getAllSyncSessionMap } from "./sync-refs"
import { resolveNotificationProjectLabel, usableSessionNotificationTitle } from "./notification-session-context"
import { useProjectsStore } from "@/stores/useProjectsStore"
import { useUIStore } from "@/stores/useUIStore"
import { recordSessionError, responseBodyOf, summarizeOpenCodeError } from "./session-error-log"
import { extensionToastAction } from "@/lib/guests/extension-toast-action"
import { openSessionFromToast } from "./session-navigation"
import { revealPanelQuestion } from "@/lib/workflows/panel"
import { revealRequest, revealWaitingPage } from "./request-reveal"
import { getPermissionToastKey, permissionToastCopy, showPermissionNeededToast } from "./permission-toast"
import { type DirectoryEventBatch, getDirectoryEventState } from "./directory-event-batch"
import { isViewedInCurrentSession } from "./viewed-sessions"
import { resolveCachedSessionDirectory } from "./event-routing-index"

export const pendingFormToastIds = new Set<string>()

export const pendingPermissionToastIds = new Set<string>()

export const pendingVSCodePermissionEvents = new Map<string, { sessionID: string }>()

export const getVSCodePermissionEventKey = (
  runtimeKey: string,
  directory: string,
  sessionID?: string,
  requestID?: string,
): string | null => {
  const requestKey = getPermissionToastKey(sessionID, requestID)
  return requestKey ? JSON.stringify([runtimeKey, directory, requestKey]) : null
}

export const getFormToastKey = (sessionID?: string, requestID?: string) => {
  if (!sessionID || !requestID) return null
  return `${sessionID}:${requestID}`
}

const FORM_TOAST_DESCRIPTION = "Agent is waiting for your input"

export const openRequestFromToast = (sessionID: string, directory: string, requestID: string) => {
  openSessionFromToast(sessionID, directory)
  revealRequest(requestID)
}

export const formToastAction = (sessionID: string, directory: string, formID: string) => (
  sessionID === LOCATION_SCOPED_FORM_SESSION_ID
    ? undefined
    : {
        label: formatMessage(useI18nStore.getState().dictionary, "layout.notifications.openSession"),
        onClick: () => openRequestFromToast(sessionID, directory, formID),
      }
)

export const trimmedOrUndefined = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim()
  return trimmed && trimmed.length > 0 ? trimmed : undefined
}

const notificationToastId = (kind?: string, title?: string, body?: string, tag?: string): string | undefined => {
  if (tag) return tag
  const fallback = [kind, title, body].filter(Boolean).join("|")
  return fallback || undefined
}

export const showPluginNotificationToast = (kind?: string, title?: string, body?: string, tag?: string, guestId?: string): void => {
  if (kind !== "plugin" || !title) return
  toast.info(title, {
    id: notificationToastId(kind, title, body, tag),
    description: body,
    action: extensionToastAction(guestId),
  })
}

const isSubtaskSession = (
  sessionID: string,
  directory: string,
  childStores: ChildStoreManager,
  batch?: DirectoryEventBatch,
): boolean => {
  const store = childStores.getChild(directory)
  const stored = store ? getDirectoryEventState(store, batch).session.find((s) => s.id === sessionID) : undefined
  const session = stored ?? useGlobalSessionsStore.getState().entityById.get(sessionID)
  return Boolean(session?.parentID)
}

export const notifyPermissionAsked = (permission: PermissionRequest, directory: string): void => {
  const isViewed = isViewedInCurrentSession(directory, permission.sessionID)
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

export const notifyFormCreated = (form: FormRequest, directory: string): void => {
  const sessionID = form.sessionID
  const toastKey = getFormToastKey(sessionID, form.id)
  if (isViewedInCurrentSession(directory, sessionID) || !toastKey || pendingFormToastIds.has(toastKey)) return
  pendingFormToastIds.add(toastKey)
  toast.info(form.title, {
    id: `form-${toastKey}`,
    description: formatMessage(useI18nStore.getState().dictionary, "layout.notifications.questionFallback"),
    source: "question",
    session: sessionID,
    directory,
    actionRecord: { type: "open-session", sessionId: sessionID, directory },
    dedupeKey: `form:${toastKey}`,
    action: formToastAction(sessionID, directory, form.id),
  })
  maybePlayNotificationSound("question", { viewingSession: false })
}

export const notifyWaitingPage = (event: Extract<SyncEvent, { type: "openchamber.page-waiting" }>): void => {
  const { sessionID, page } = event.properties
  const directory = event.properties.directory ?? resolveCachedSessionDirectory(sessionID)
  if (!directory || isViewedInCurrentSession(directory, sessionID)) return
  toast.info(page.title, {
    id: `page-${sessionID}:${page.id}`,
    description: FORM_TOAST_DESCRIPTION,
    source: "question",
    session: sessionID,
    directory,
    actionRecord: { type: "open-session", sessionId: sessionID, directory },
    dedupeKey: `page:${sessionID}:${page.id}`,
    action: {
      label: formatMessage(useI18nStore.getState().dictionary, "layout.notifications.openSession"),
      onClick: () => {
        revealWaitingPage(sessionID)
        openSessionFromToast(sessionID, directory)
        revealPanelQuestion(sessionID, directory)
      },
    },
  })
  maybePlayNotificationSound("question", { viewingSession: false })
}

export const notifyBlockingRequestWithoutStore = (payload: SyncEvent, directory: string): void => {
  if (isVSCodeRuntime()) return
  if (payload.type === "permission.asked") {
    notifyPermissionAsked(payload.properties, directory)
    return
  }
  if (payload.type === "form.created") {
    notifyFormCreated(payload.properties.form, directory)
  }
}

export const recordTurnOutcomeNotification = (
  payload: Extract<SyncEvent, { type: "session.idle" | "session.error" }>,
  directory: string,
  childStores: ChildStoreManager,
  batch?: DirectoryEventBatch,
): void => {
  const { sessionID } = payload.properties
  if (!sessionID) return
  const errorSummary = payload.type === "session.error" ? summarizeOpenCodeError(payload.properties.error) : null
  const responseBody = payload.type === "session.error" ? responseBodyOf(payload.properties.error) : null
  if (errorSummary) {
    recordSessionError({ sessionId: sessionID, directory, ...errorSummary })
  }
  const isSubtask = isSubtaskSession(sessionID, directory, childStores, batch)
  const viewingSession = isViewedInCurrentSession(directory, sessionID)
  const store = childStores.getChild(directory)
  const storedSession = store ? getDirectoryEventState(store, batch).session.find((s) => s.id === sessionID) : undefined
  const sessionTitle = usableSessionNotificationTitle(storedSession?.title, sessionID)
    ?? usableSessionNotificationTitle(getAllSyncSessionMap().get(sessionID)?.title, sessionID)
  appendNotification({
    directory,
    session: sessionID,
    sessionTitle,
    projectLabel: resolveNotificationProjectLabel(
      directory,
      useProjectsStore.getState().projects,
    ),
    subtask: isSubtask,
    time: Date.now(),
    viewed: viewingSession,
    ...(errorSummary
      ? { type: "error" as const, error: errorSummary }
      : { type: "turn-complete" as const }),
  })
  if (errorSummary && !isSubtask) {
    appendErrorNotification({
      directory,
      session: sessionID,
      time: Date.now(),
      error: { ...errorSummary, responseBody },
    })
  }
  if (payload.type === "session.error" && isSubtask && !useUIStore.getState().notifyOnSubagentErrors) {
    return
  }
  maybePlayNotificationSound(
    payload.type === "session.error"
      ? "error"
      : isSubtask
        ? "subtask"
        : "completion",
    { viewingSession },
  )
}
