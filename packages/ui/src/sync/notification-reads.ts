import { clearDesktopSessionNotifications } from "@/lib/macDesktop";
import { clearNativeSessionNotifications, nativeSessionBannersAvailable } from "@/lib/nativeNotifications";
import { runtimeFetch } from "@/lib/runtime-fetch";
import { getKnownSessionIds, getSessionFamilyIds, getUnreadSessionIds, markSessionsUnreadSeen, markSessionUnreadSeen } from "./session-unread";
import { useNotificationStore } from "./notification-store";

function closeWebPushSessionNotifications(sessionId: string) {
  void navigator.serviceWorker?.getRegistration()
    .then((registration) => registration?.getNotifications())
    .then((shown) => {
      for (const notification of shown ?? []) {
        if (notification.data?.sessionId === sessionId) notification.close();
      }
    })
    .catch(() => { /* a browser without push notifications has nothing to close */ });
}

function clearSessionNotifications(sessionId: string, { clearNativeBanners = true } = {}) {
  clearDesktopSessionNotifications(sessionId);
  closeWebPushSessionNotifications(sessionId);
  if (clearNativeBanners && nativeSessionBannersAvailable()) void clearNativeSessionNotifications(getSessionFamilyIds(sessionId));
  runtimeFetch(`/api/sessions/${encodeURIComponent(sessionId)}/view`, { method: "POST" })
    .catch(() => { /* the phones drop them with the next push */ });
}

export function markSessionViewed(sessionId: string): void {
  useNotificationStore.getState().markSessionViewed(sessionId);
  markSessionUnreadSeen(sessionId);
  clearSessionNotifications(sessionId);
}

export function markSessionRead(sessionId: string): void {
  useNotificationStore.getState().markSessionViewed(sessionId);
  markSessionUnreadSeen(sessionId, { explicit: true });
  clearSessionNotifications(sessionId);
}

export function markAllSessionsViewed(): void {
  if (nativeSessionBannersAvailable()) void clearNativeSessionNotifications(getKnownSessionIds());
  for (const sessionId of markSessionsUnreadSeen(getUnreadSessionIds(), { explicit: true })) {
    clearSessionNotifications(sessionId, { clearNativeBanners: false });
  }
  const state = useNotificationStore.getState();
  state.markAllRead(
    state.list
      .filter((item) => item.source === 'session' && !item.read)
      .map((item) => item.id),
  );
}
