import { useEffect, useState } from "react";

import { AddMachineDialog } from "@/components/sections/machines/AddMachineDialog";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { ADD_MACHINE_FRAME, ADD_MACHINE_ID } from "../../../src/ui/add-machine-dialog.states";

const noop = () => undefined;

export function AddMachineDialogFixture() {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!frame) return;
    const tag = () => {
      const popup = frame.querySelector('[data-slot="dialog-content"]');
      if (!popup) return;
      popup.setAttribute("data-testid", ADD_MACHINE_ID);
      const named = (selector: string, name: string) => popup.querySelector(selector)?.setAttribute("data-testid", `${ADD_MACHINE_ID}-${name}`);
      named("#machine-link", "link");
      const buttons = [...popup.querySelectorAll("form button")];
      buttons.at(-1)?.setAttribute("data-testid", `${ADD_MACHINE_ID}-submit`);
      buttons.at(-2)?.setAttribute("data-testid", `${ADD_MACHINE_ID}-cancel`);
      named('[role="status"]', "status");
    };
    const observer = new MutationObserver(tag);
    observer.observe(frame, { childList: true, subtree: true });
    tag();
    return () => observer.disconnect();
  }, [frame]);
  return (
    <div ref={setFrame} data-testid="fixture" style={{ ...ADD_MACHINE_FRAME, position: "relative", transform: "translateZ(0)" }}>
      {frame ? (
        <I18nProvider>
          <TooltipProvider>
            <OverlayContainerContext.Provider value={frame}>
              <AddMachineDialog onClose={noop} onAdded={noop} />
            </OverlayContainerContext.Provider>
          </TooltipProvider>
        </I18nProvider>
      ) : null}
    </div>
  );
}
