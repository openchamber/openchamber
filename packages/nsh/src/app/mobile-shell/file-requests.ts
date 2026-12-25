import { cleanup } from "nsh";

import { fileNameOf, sessionLineage } from "@/apps/mobileFileRequest";
import { subscribeOpenchamberEvents } from "@/lib/openchamberEvents";
import { opencodeClient } from "@/lib/opencode/client";
import { openSession } from "@/lib/router/openSessionFromRoute";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../../lib/i18n";
import { toast } from "../../ui/toast";

const readSession = async (id: string) => useGlobalSessionsStore.getState().entityById.get(id)
  ?? await opencodeClient.getSession(id).catch(() => null);

export function followFileRequests(shell: { openFiles: () => void; showChat: () => void }): void {
  cleanup(subscribeOpenchamberEvents((event) => {
    if (event.type !== "file-open-request") return;
    const directory = event.directory ?? useDirectoryStore.getState().currentDirectory;
    if (!directory) return;
    const { path, sessionId } = event;
    const showFile = () => {
      useUIStore.getState().openContextFile(directory, path);
      shell.openFiles();
    };
    if (!sessionId) {
      showFile();
      return;
    }
    void sessionLineage(sessionId, readSession).then((lineage) => {
      const isViewed = () => {
        const { currentSessionId } = useSessionUIStore.getState();
        return currentSessionId === sessionId || lineage.some((session) => session.id === currentSessionId);
      };
      if (isViewed()) {
        showFile();
        return;
      }
      const title = lineage[0]?.title;
      toast.info(fileNameOf(path), {
        id: `file-open-${sessionId}:${path}`,
        description: title ? t("chat.fileOpenRequest.toast.description", { session: title }) : t("chat.fileOpenRequest.toast.descriptionUntitled"),
        action: {
          label: t("chat.fileOpenRequest.toast.openSession"),
          onClick: () => {
            void openSession(sessionId, { directory });
            shell.showChat();
            if (isViewed()) showFile();
          },
        },
      });
    });
  }));
}
