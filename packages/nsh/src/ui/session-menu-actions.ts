import { Clipboard, platform, UrlScheme } from "nsh";

import { toggleSessionRead } from "@/components/session/sessionReadActions";
import type { Session } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { sessionLinkForNotification } from "../desktop/links";
import { t } from "../lib/i18n";
import { translateUi } from "../lib/i18n/ui-translate";
import { snapshot } from "../state/bind";
import { toast } from "./toast";

export function toggleSessionMenuRead(session: Session, unread: boolean, directory?: string | null) {
  const store = snapshot(useGlobalSessionsStore);
  if (!store.entityById.has(session.id)) {
    store.upsertSession(session.directory || !directory ? session : { ...session, directory });
  }
  toggleSessionRead(session.id, unread, translateUi);
}

export async function copySessionLink(sessionId: string) {
  try {
    const address = platform.os === "web" ? UrlScheme.url() : null;
    const page = address ? new URL(address) : null;
    const link = page && (page.protocol === "http:" || page.protocol === "https:")
      ? new URL(page.pathname, page.origin)
      : null;
    link?.searchParams.set("session", sessionId);
    const status = await Clipboard.writeText(link?.href ?? sessionLinkForNotification({ sessionId }));
    if (status !== "failed") {
      toast.success(t("sessions.sidebar.session.copySessionLink.success"));
      return;
    }
  } catch (error) {
    console.error("[sessions] failed to copy session link", error);
  }
  toast.error(t("sessions.sidebar.session.copySessionLink.error"));
}
