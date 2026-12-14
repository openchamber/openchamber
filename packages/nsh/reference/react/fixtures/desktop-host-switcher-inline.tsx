import * as React from "react";

import { DesktopHostSwitcherInline } from "@/components/desktop/DesktopHostSwitcherInline";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider, useI18nStore } from "@/lib/i18n";

import {
  desktopHostSwitcherInlineDialog,
  desktopHostSwitcherInlineLocale,
  desktopHostSwitcherInlineOpenState,
  desktopHostSwitcherInlineStates,
} from "../../../src/ui/desktop-host-switcher-inline.states";
import { Tagger } from "./tag";

type FrameProps = Pick<(typeof desktopHostSwitcherInlineStates)[number], "id" | "width" | "direction">;

const Frame = React.memo(function Frame({ id, width, direction }: FrameProps) {
  return (
    <div data-testid={`${id}-frame`} dir={direction} style={{ width, display: "flex", alignItems: "center" }}>
      <DesktopHostSwitcherInline />
    </div>
  );
});

function tag(root: HTMLElement) {
  for (const { id } of desktopHostSwitcherInlineStates) {
    root.querySelector(`[data-testid="${id}-frame"] > [data-oc-host-switcher]`)?.setAttribute("data-testid", id);
  }
  root.querySelector('[data-slot="dialog-content"]')?.setAttribute("data-testid", desktopHostSwitcherInlineDialog);
}

export function DesktopHostSwitcherInlineFixture() {
  const [localized, setLocalized] = React.useState(false);
  const [desktop, setDesktop] = React.useState(false);
  const [container, setContainer] = React.useState<HTMLElement | null>(null);

  React.useEffect(() => {
    const previous = window.__OPENCHAMBER_ELECTRON__;
    window.__OPENCHAMBER_ELECTRON__ = undefined;
    let active = true;
    void useI18nStore.getState().applyProfileLocale(desktopHostSwitcherInlineLocale).then((applied) => {
      if (active && applied) setLocalized(true);
    });
    return () => {
      active = false;
      window.__OPENCHAMBER_ELECTRON__ = previous;
    };
  }, []);

  React.useLayoutEffect(() => {
    if (!localized) return;
    window.__OPENCHAMBER_ELECTRON__ = { runtime: "electron" };
    setContainer(document.getElementById("fixture"));
    setDesktop(true);
  }, [localized]);

  React.useLayoutEffect(() => {
    if (!desktop || new URLSearchParams(location.search).get("state") !== desktopHostSwitcherInlineOpenState.id) return;
    container?.querySelector<HTMLButtonElement>(
      `[data-testid="${desktopHostSwitcherInlineOpenState.from}-frame"] > [data-oc-host-switcher]`,
    )?.click();
  }, [container, desktop]);

  if (!localized) return null;
  return (
    <I18nProvider>
      <OverlayContainerContext.Provider value={container}>
        <Tagger apply={tag} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {desktopHostSwitcherInlineStates.map(({ id, width, direction, props }) =>
            !props.isDesktopShell || desktop ? <Frame key={id} id={id} width={width} direction={direction} /> : null
          )}
        </div>
      </OverlayContainerContext.Provider>
    </I18nProvider>
  );
}
