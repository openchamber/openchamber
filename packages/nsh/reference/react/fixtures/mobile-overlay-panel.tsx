import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { MobileOverlayPanel } from "@/components/ui/MobileOverlayPanel";
import { MobileSheetRow, MobileSheetSearch } from "@/components/ui/MobileSheetList";
import { I18nProvider } from "@/lib/i18n";

import { panelFooterLabel, panelRows, panelSearchPlaceholder, panelTitle } from "../../../src/ui/mobile-overlay-panel/mobile-overlay-panel.states";

export function MobileOverlayPanelFixture() {
  const root = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => setReady(true), []);
  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => {
      const overlay = root.current?.querySelector('[role="dialog"]');
      if (!(overlay instanceof HTMLElement)) return;
      overlay.dataset.testid = "panel-overlay";
      const sheet = overlay.firstElementChild;
      if (!sheet) throw new Error("Missing mobile overlay sheet");
      sheet.setAttribute("data-testid", "panel-sheet");
      const [header, subheader, content, footer] = sheet.children;
      const close = header.querySelector("button");
      const title = header.querySelector("h2");
      if (!close || !title) throw new Error("Missing mobile overlay header controls");
      header.setAttribute("data-testid", "panel-header");
      close.setAttribute("data-testid", "panel-close");
      title.setAttribute("data-testid", "panel-title");
      subheader.setAttribute("data-testid", "panel-subheader");
      content.setAttribute("data-testid", "panel-content");
      footer.setAttribute("data-testid", "panel-footer");
    }, 50);
    return () => window.clearTimeout(timer);
  }, [ready]);
  return (
    <I18nProvider>
      <div ref={root} style={{ position: "relative", width: 1280, height: 800 }}>
        <div id="mobile-overlay-root" />
        {ready ? (
          <MobileOverlayPanel
            open
            title={panelTitle}
            onClose={() => {}}
            subheader={<MobileSheetSearch value="" onChange={() => {}} placeholder={panelSearchPlaceholder} />}
            footer={<Button variant="outline" size="sm" className="w-full">{panelFooterLabel}</Button>}
          >
            {panelRows.map((row) => (
              <MobileSheetRow key={row.id} data-testid={row.id} meta={row.meta} selected={row.selected}>
                {row.label}
              </MobileSheetRow>
            ))}
          </MobileOverlayPanel>
        ) : null}
      </div>
    </I18nProvider>
  );
}
