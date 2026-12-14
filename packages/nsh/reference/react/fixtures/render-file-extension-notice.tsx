import { useLayoutEffect } from "react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { renderFileExtensionNotice } from "@/components/views/files/view/renderFileExtensionNotice";
import { formatMessage } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { dict as english } from "@/lib/i18n/messages/en";

import { fileExtensionNoticeStates } from "../../../src/ui/render-file-extension-notice.states";

export function FileExtensionNoticeFixture() {
  useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;

    const tag = () => {
      const popups = [...document.querySelectorAll<HTMLElement>('[data-slot="tooltip-content"][data-open]')];
      for (const { id, locale } of fileExtensionNoticeStates) {
        const notice = fixture.querySelector(`[data-testid="${id}-frame"] > div`);
        if (!notice) continue;
        notice.setAttribute("data-testid", id);
        notice.querySelector(":scope > svg")?.setAttribute("data-testid", `${id}-icon`);
        notice.querySelector(":scope > span")?.setAttribute("data-testid", `${id}-text`);
        const action = notice.querySelector("button");
        action?.setAttribute("data-testid", `${id}-action`);
        if (!action?.hasAttribute("data-popup-open")) continue;
        const label = formatMessage(locale === "ar" ? arabic : english, "contextTooltips.files.excalidrawSettings");
        const tooltip = popups.find((popup) => popup.textContent === label && (!popup.dataset.testid || popup.dataset.testid === `${id}-action-tooltip`));
        if (!tooltip) continue;
        tooltip.setAttribute("data-testid", `${id}-action-tooltip`);
        let portal = tooltip;
        while (portal.parentElement && portal.parentElement !== document.body && portal.parentElement !== fixture) {
          portal = portal.parentElement;
        }
        if (portal !== fixture && portal.parentElement === document.body) fixture.append(portal);
      }
    };

    tag();
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-popup-open", "data-open"] });
    return () => observer.disconnect();
  }, []);

  return (
    <TooltipProvider delayDuration={300} skipDelayDuration={150}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {fileExtensionNoticeStates.map(({ id, width, direction, locale, fileKinds }) => (
          <div key={id} data-testid={`${id}-frame`} dir={direction} style={{ width }}>
            {renderFileExtensionNotice({
              fileKinds,
              fileCanvas: { openExcalidrawExtensionCard: () => {} },
              t: (key, params) => formatMessage(locale === "ar" ? arabic : english, key, params),
            })}
          </div>
        ))}
      </div>
    </TooltipProvider>
  );
}
