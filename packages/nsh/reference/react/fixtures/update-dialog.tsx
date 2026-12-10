import { useLayoutEffect, useState } from "react";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { UpdateDialog } from "@/components/ui/UpdateDialog";
import { I18nProvider } from "@/lib/i18n";
import type { UpdateInfo } from "@/lib/desktop";
import { opencodeClient } from "@/lib/opencode/client";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncContext, SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { updateInfo } from "../../../src/ui/update-dialog/states";
import { Tagger } from "./tag";

const tag = (root: HTMLElement) => {
  const dialog = root.querySelector('[role="dialog"]');
  dialog?.setAttribute("data-testid", "update-dialog");
  dialog?.querySelector('[data-slot="dialog-close"]')?.setAttribute("data-testid", "update-close");
  dialog?.querySelector("a[href*='/releases']")?.setAttribute("data-testid", "update-github");
  [...(dialog?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.trim() === "Download Update")
    ?.setAttribute("data-testid", "update-download");
};

export function UpdateDialogFixture() {
  const info: UpdateInfo = { ...updateInfo, available: true };
  const container = document.getElementById("fixture");
  const [sync] = useState(() => {
    const childStores = new ChildStoreManager();
    const runtimeKey = "reference:update-dialog";
    const directory = "";
    return {
      childStores,
      runtimeKey,
      directory,
      sdk: opencodeClient.getSdkClient(),
      currentDirectory: { get: () => directory, subscribe: () => () => undefined },
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    };
  });
  useLayoutEffect(() => () => sync.messageLoader.dispose(), [sync]);
  useLayoutEffect(() => {
    if (!container) return;
    Object.assign(container.style, { display: "block", position: "fixed", inset: "0" });
    return () => container.removeAttribute("style");
  }, [container]);
  return (
    <I18nProvider>
      <SyncRuntimeContext.Provider value={sync}>
        <SyncContext.Provider value={sync}>
          <OverlayContainerContext.Provider value={container}>
            <Tagger apply={tag} />
            <UpdateDialog
              open onOpenChange={() => {}}
              info={info} downloading={false} downloaded={false} progress={null} error={null}
              onDownload={() => {}} onRestart={() => {}}
            />
          </OverlayContainerContext.Provider>
        </SyncContext.Provider>
      </SyncRuntimeContext.Provider>
    </I18nProvider>
  );
}
