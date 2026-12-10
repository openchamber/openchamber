import { useState } from "react";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { UpdateDialog } from "@/components/ui/UpdateDialog";
import { I18nProvider } from "@/lib/i18n";
import type { UpdateInfo } from "@/lib/desktop";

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
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  return (
    <div ref={setContainer} style={{ width: 1280, height: 800 }}>
      {container && (
        <I18nProvider>
          <OverlayContainerContext.Provider value={container}>
            <Tagger apply={tag} />
            <UpdateDialog
              open onOpenChange={() => {}}
              info={info} downloading={false} downloaded={false} progress={null} error={null}
              onDownload={() => {}} onRestart={() => {}}
            />
          </OverlayContainerContext.Provider>
        </I18nProvider>
      )}
    </div>
  );
}
