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
      const sheet = overlay.firstElementChild as HTMLElement;
      sheet.dataset.testid = "panel-sheet";
      const [header, subheader, content, footer] = [...sheet.children] as HTMLElement[];
      header.dataset.testid = "panel-header";
      (header.querySelector("button") as HTMLElement).dataset.testid = "panel-close";
      (header.querySelector("h2") as HTMLElement).dataset.testid = "panel-title";
      subheader.dataset.testid = "panel-subheader";
      content.dataset.testid = "panel-content";
      footer.dataset.testid = "panel-footer";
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
