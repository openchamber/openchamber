import React, { useState } from "react";

import { WorkStatusSectionsDialog } from "@/components/chat/work-status/WorkStatusSectionsDialog";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import {
  WORK_STATUS_SECTIONS_DIALOG_ID,
  WORK_STATUS_SECTIONS_FRAME,
  workStatusSectionsSeed,
} from "../../../src/ui/work-status-sections-dialog.states";

const ID = WORK_STATUS_SECTIONS_DIALOG_ID;

function tag(root: ParentNode) {
  const popup = root.querySelector<HTMLElement>('[data-slot="dialog-content"]');
  if (!popup) return;
  popup.dataset.testid = ID;
  popup.querySelectorAll<HTMLElement>("[data-settings-item^='chat.work-status.section.']").forEach((row) => {
    const section = row.dataset.settingsItem?.split(".").pop();
    const sortable = row.parentElement;
    if (!section || !sortable) return;
    sortable.dataset.testid = `${ID}-row-${section}`;
    const handle = sortable.querySelector<HTMLElement>("button");
    if (handle) handle.dataset.testid = `${ID}-handle-${section}`;
    if (sortable.parentElement) sortable.parentElement.dataset.testid = `${ID}-list`;
  });
  const footer = popup.querySelector<HTMLElement>(".border-t.pt-3");
  if (footer) {
    footer.dataset.testid = `${ID}-footer`;
    const showAll = footer.querySelector<HTMLElement>("button");
    if (showAll) showAll.dataset.testid = `${ID}-show-all`;
  }
}

function Tagging() {
  React.useLayoutEffect(() => {
    const run = () => tag(document);
    const observer = new MutationObserver(run);
    run();
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return null;
}

export function WorkStatusSectionsDialogFixture() {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  React.useState(() => {
    useUIStore.setState({ ...workStatusSectionsSeed });
    return null;
  });
  return (
    <div ref={setFrame} style={{ position: "relative", transform: "translateZ(0)", overflow: "hidden", ...WORK_STATUS_SECTIONS_FRAME }}>
      {frame ? (
        <I18nProvider>
          <OverlayContainerContext.Provider value={frame}>
            <WorkStatusSectionsDialog open onOpenChange={() => undefined} />
            <Tagging />
          </OverlayContainerContext.Provider>
        </I18nProvider>
      ) : null}
    </div>
  );
}
