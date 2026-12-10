import React, { useState } from "react";

import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider } from "@/lib/i18n";

import { CONFIRM_FRAME, confirmRequest } from "../../../src/ui/confirm-dialog.states";

function Asking() {
  const { confirm, dialog } = useConfirmDialog();
  React.useEffect(() => {
    void confirm(confirmRequest);
  }, [confirm]);
  React.useLayoutEffect(() => {
    const timer = window.setTimeout(() => {
      const popup = document.querySelector<HTMLElement>('[data-slot="dialog-content"]');
      if (!popup) return;
      popup.dataset.testid = "confirm-popup";
      const tag = (selector: string, id: string) => {
        const el = popup.querySelector<HTMLElement>(selector);
        if (el) el.dataset.testid = id;
      };
      tag('[data-slot="dialog-header"]', "confirm-header");
      tag('[data-slot="dialog-title"]', "confirm-title");
      tag('[data-slot="dialog-description"]', "confirm-message");
      tag('[data-slot="dialog-footer"]', "confirm-footer");
      const buttons = popup.querySelectorAll<HTMLElement>('[data-slot="dialog-footer"] button');
      if (buttons[0]) buttons[0].dataset.testid = "confirm-decline";
      if (buttons[1]) buttons[1].dataset.testid = "confirm-action";
    }, 100);
    return () => window.clearTimeout(timer);
  }, []);
  return dialog;
}

export function ConfirmDialogFixture() {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  return (
    <div ref={setFrame} style={{ position: "relative", transform: "translateZ(0)", overflow: "hidden", ...CONFIRM_FRAME }}>
      {frame ? (
        <I18nProvider>
          <OverlayContainerContext.Provider value={frame}>
            <Asking />
          </OverlayContainerContext.Provider>
        </I18nProvider>
      ) : null}
    </div>
  );
}
