import { useEffect, useState } from "react";

import { HelpDialog } from "@/components/ui/HelpDialog";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import { HELP_FRAME, helpTestIds as ids } from "../../../src/ui/help-dialog/help-dialog.states";

function label(frame: HTMLElement) {
  const popup = frame.querySelector('[data-slot="dialog-content"]');
  if (!popup) return false;
  popup.setAttribute("data-testid", ids.popup);
  popup.querySelector('[data-slot="dialog-title"]')?.setAttribute("data-testid", ids.title);
  popup.querySelector('[data-slot="dialog-description"]')?.setAttribute("data-testid", ids.description);
  const columns = [...(popup.querySelector(".grid")?.children ?? [])];
  let section = 0;
  let row = 0;
  columns.forEach((column, at) => {
    column.setAttribute("data-testid", ids.column(at));
    for (const block of [...column.children]) {
      if (block.tagName === "UL") {
        block.setAttribute("data-testid", ids.tips);
        [...block.children].forEach((tip, index) => tip.setAttribute("data-testid", ids.tip(index)));
        continue;
      }
      block.setAttribute("data-testid", ids.section(section));
      block.querySelector("h3")?.setAttribute("data-testid", ids.sectionTitle(section));
      for (const line of [...(block.querySelector(".space-y-1")?.children ?? [])]) {
        line.setAttribute("data-testid", ids.row(row));
        line.querySelector(".typography-meta")?.setAttribute("data-testid", ids.label(row));
        line.querySelectorAll("kbd").forEach((key, index) => key.setAttribute("data-testid", ids.key(row, index)));
        row += 1;
      }
      section += 1;
    }
  });
  return true;
}

export function HelpDialogFixture() {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    useUIStore.setState({ isHelpDialogOpen: true });
  }, []);
  useEffect(() => {
    if (!frame) return;
    if (label(frame)) return;
    const observer = new MutationObserver(() => {
      if (label(frame)) observer.disconnect();
    });
    observer.observe(frame, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [frame]);
  return (
    <div ref={setFrame} style={{ position: "relative", transform: "translateZ(0)", overflow: "hidden", ...HELP_FRAME }}>
      {frame ? (
        <I18nProvider>
          <OverlayContainerContext.Provider value={frame}>
            <HelpDialog />
          </OverlayContainerContext.Provider>
        </I18nProvider>
      ) : null}
    </div>
  );
}
