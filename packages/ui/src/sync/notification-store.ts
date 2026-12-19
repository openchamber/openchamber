
import { create } from "zustand"
import { clearDesktopSessionNotifications } from "@/lib/macDesktop"
import { clearNativeSessionNotifications, nativeSessionBannersAvailable } from "@/lib/nativeNotifications"
import { runtimeFetch } from "@/lib/runtime-fetch"
import { getKnownSessionIds, getSessionFamilyIds, getUnreadSessionIds, markSessionsUnreadSeen, markSessionUnreadSeen } from "./session-unread"

export type ErrorNotification = {
  directory?: string
  session?: string
  time: number
  error?: { name: string | null; message: string | null; responseBody?: string | null }
}

const MAX_NOTIFICATIONS = 500
const NOTIFICATION_TTL_MS = 1000 * 60 * 60 * 24 * 30

function pruneNotifications(list: ErrorNotification[]): ErrorNotification[] {
  const cutoff = Date.now() - NOTIFICATION_TTL_MS
  const pruned = list.filter((n) => n.time >= cutoff)
  if (pruned.length <= MAX_NOTIFICATIONS) return pruned
  return pruned.slice(pruned.length - MAX_NOTIFICATIONS)
}

interface NotificationStore {
  list: ErrorNotification[]
  append: (notification: ErrorNotification) => void
}

export const useNotificationStore = create<NotificationStore>((set, get) => ({
  list: [],
  append: (notification) => {
    set({ list: pruneNotifications([...get().list, notification]) })
  },
}))

export function appendErrorNotification(notification: ErrorNotification) {
  useNotificationStore.getState().append(notification)
}

function closeWebPushSessionNotifications(sessionId: string) {
  void navigator.serviceWorker?.getRegistration()
    .then((registration) => registration?.getNotifications())
    .then((shown) => {
      for (const notification of shown ?? []) {
        if (notification.data?.sessionId === sessionId) notification.close()
      }
    })
    .catch(() => { /* a browser without push notifications has nothing to close */ })
}

function clearSessionNotifications(sessionId: string, { clearNativeBanners = true } = {}) {
  clearDesktopSessionNotifications(sessionId)
  closeWebPushSessionNotifications(sessionId)
  if (clearNativeBanners && nativeSessionBannersAvailable()) void clearNativeSessionNotifications(getSessionFamilyIds(sessionId))
  runtimeFetch(`/api/sessions/${encodeURIComponent(sessionId)}/view`, { method: "POST" })
    .catch(() => { /* the phones drop them with the next push */ })
}

export function markSessionViewed(sessionId: string) {
  markSessionUnreadSeen(sessionId)
  clearSessionNotifications(sessionId)
}

export function markSessionRead(sessionId: string) {
  markSessionUnreadSeen(sessionId, { explicit: true })
  clearSessionNotifications(sessionId)
}

export function markAllSessionsViewed() {
  if (nativeSessionBannersAvailable()) void clearNativeSessionNotifications(getKnownSessionIds())
  for (const sessionId of markSessionsUnreadSeen(getUnreadSessionIds(), { explicit: true })) {
    clearSessionNotifications(sessionId, { clearNativeBanners: false })
  }
}

export function useLatestSessionError(sessionId: string): ErrorNotification | null {
  return useNotificationStore((s) => {
    if (!sessionId) return null
    for (let index = s.list.length - 1; index >= 0; index -= 1) {
      const notification = s.list[index]
      if (notification.session === sessionId) return notification
    }
    return null
  })
}
