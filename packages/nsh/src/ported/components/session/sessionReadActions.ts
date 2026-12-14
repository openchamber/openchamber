import type { I18nKey, I18nParams } from "@/lib/i18n";
import { clearDesktopSessionNotifications } from "@/lib/desktop";
import { runtimeFetch } from "@/lib/runtime-fetch";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { canSessionBeUnread, markSessionUnread, markSessionUnreadSeen } from "@/sync/session-unread";

import { toast } from "../../../ui/toast";

// packages/ui's components/session/sessionReadActions. Marking read there goes
// through sync/notification-store, which reaches the per-event sync layer NSH
// runs in Rust (shared-modules.json "hot"). This marks the session seen and
// clears its notifications as markSessionRead does: the desktop banners and the
// server's view, which tells phones to drop their pushes. It does not clear the
// phone's own banners (lib/nativeNotifications reaches the same hot layer), and
// NSH has no web push service worker to close.
const markSessionRead = (sessionId: string): void => {
  markSessionUnreadSeen(sessionId, { explicit: true });
  clearDesktopSessionNotifications(sessionId);
  runtimeFetch(`/api/sessions/${encodeURIComponent(sessionId)}/view`, { method: "POST" })
    .catch(() => { /* the phones drop them with the next push */ });
};

export const toggleSessionRead = (
  sessionId: string,
  unread: boolean,
  t: (key: I18nKey, params?: I18nParams) => string,
): void => {
  if (!canSessionBeUnread(useGlobalSessionsStore.getState().entityById.get(sessionId))) return;
  if (unread) {
    markSessionRead(sessionId);
    return;
  }
  void markSessionUnread(sessionId).then((saved) => {
    if (!saved) toast.error(t("sessions.sidebar.session.unread.markFailed"));
  });
};
