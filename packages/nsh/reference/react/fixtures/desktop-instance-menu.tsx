import * as React from "react";

import { DesktopInstanceMenu } from "@/components/desktop/DesktopInstanceMenu";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { DESKTOP_INSTANCE_TRIGGER_CLASS, desktopInstanceMenuStates } from "../../../src/ui/desktop-instance-menu.states";

function DesktopShell({ desktop, children }: { desktop: boolean; children: React.ReactNode }) {
  const [ready, setReady] = React.useState(false);
  React.useLayoutEffect(() => {
    if (desktop) {
      // SAFETY: isDesktopShell reads only `runtime` of the Electron global; the fixture stands in for that one field.
      const electron = { runtime: "electron" } as NonNullable<Window["__OPENCHAMBER_ELECTRON__"]>;
      window.__OPENCHAMBER_ELECTRON__ = electron;
    }
    setReady(true);
  }, [desktop]);
  return ready ? children : null;
}

function tag(root: HTMLElement) {
  for (const state of desktopInstanceMenuStates) {
    root.querySelector(`[data-testid="${state.id}-frame"] > button`)?.setAttribute("data-testid", state.id);
  }
}

function Tagger() {
  React.useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const run = () => {
      observer.disconnect();
      tag(root);
      observer.observe(root, { childList: true, subtree: true });
    };
    const observer = new MutationObserver(run);
    run();
    return () => observer.disconnect();
  }, []);
  return null;
}

export function DesktopInstanceMenuFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger />
        <DesktopShell desktop>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 16, padding: 16 }}>
            {desktopInstanceMenuStates.map((state) => (
              <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
                {state.desktop ? <DesktopInstanceMenu className={DESKTOP_INSTANCE_TRIGGER_CLASS} /> : null}
              </div>
            ))}
          </div>
        </DesktopShell>
      </TooltipProvider>
    </I18nProvider>
  );
}
