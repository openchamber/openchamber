import { opencodeClient } from "@/lib/opencode/client";

import { t } from "../../lib/i18n";
import { toast } from "../../ui/toast";

export function createBackgroundWork(chat: { readonly sessionId: string | null; readonly directory: string | null }, available: () => boolean) {
  return {
    available,
    move: () => {
      const { sessionId, directory } = chat;
      if (!sessionId) return;
      void opencodeClient.backgroundSessionWork(sessionId, directory).catch(() => {
        toast.error(t("chat.statusRow.background.failed"));
      });
    },
  };
}
