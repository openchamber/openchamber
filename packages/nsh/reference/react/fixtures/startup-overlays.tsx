import React from "react";

import { AppStartupOverlay } from "@/components/ui/AppStartupOverlay";
import { I18nProvider } from "@/lib/i18n";

import { OVERLAY_FRAME } from "../../../src/ui/startup-overlays.states";

export function StartupOverlaysFixture() {
  const frame = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const overlay = frame.current?.querySelector<HTMLElement>(".fixed");
    if (overlay) overlay.dataset.testid = "startup";
    const logo = overlay?.querySelector<SVGElement>("svg");
    if (logo) logo.dataset.testid = "startup-logo";
  });
  return (
    <div ref={frame} style={{ position: "relative", transform: "translateZ(0)", overflow: "hidden", ...OVERLAY_FRAME }}>
      <I18nProvider>
        <AppStartupOverlay ready={false} />
      </I18nProvider>
    </div>
  );
}
