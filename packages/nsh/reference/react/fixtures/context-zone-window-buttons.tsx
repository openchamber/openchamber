import { useLayoutEffect, useState } from "react";

import { ContextZoneWindowButtons } from "@/components/layout/ContextZoneWindowButtons";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/ar";
import { UNASSIGNED_SHORTCUT } from "@/lib/shortcuts";
import { useUIStore } from "@/stores/useUIStore";

import { contextZoneWindowButtonsLocale, contextZoneWindowButtonsStates } from "../../../src/ui/context-zone-window-buttons.states";

function tagButtonsAndTooltips(root: HTMLElement) {
  for (const { id } of contextZoneWindowButtonsStates) {
    const row = root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    if (!row) continue;
    for (const button of row.querySelectorAll("button")) {
      const icon = button.querySelector("svg");
      const isDetach = icon?.querySelector("use")?.getAttribute("href") === "#oc-external-link";
      const buttonId = `${id}-${isDetach ? "detach" : "expand"}`;
      button.dataset.testid = buttonId;
      icon?.setAttribute("data-testid", `${buttonId}-icon`);
      if (!button.hasAttribute("data-popup-open")) continue;
      const popup = document.querySelector<HTMLElement>('[data-slot="tooltip-content"][data-open]');
      if (!popup) continue;
      popup.dataset.testid = `${buttonId}-tooltip`;
      popup.dir = row.dir;
    }
  }
}

function Row({ id, width, direction, props }: (typeof contextZoneWindowButtonsStates)[number]) {
  const [expanded, setExpanded] = useState(props.expanded);
  return (
    <div data-testid={id} dir={direction} style={{ width, display: "flex", alignItems: "center" }}>
      <ContextZoneWindowButtons expandable={props.expandable} expanded={expanded} onToggleExpanded={() => setExpanded((previous) => !previous)} />
    </div>
  );
}

export function ContextZoneWindowButtonsFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const { isMobile, shortcutOverrides } = useUIStore.getState();
    const { locale, dictionary } = useI18nStore.getState();
    const params = new URLSearchParams(location.search);
    const shortcut = params.get("shortcut");
    const previousDirection = document.body.dir;
    document.body.dir = "ltr";
    useUIStore.setState({
      isMobile: params.get("detach") === "unavailable",
      shortcutOverrides: shortcut === "default" ? {} : {
        toggle_context_panel_expanded: shortcut === "custom" ? "f12 f11" : UNASSIGNED_SHORTCUT,
      },
    });
    useI18nStore.setState({ locale: contextZoneWindowButtonsLocale, dictionary: dict });
    const observer = new MutationObserver(() => tagButtonsAndTooltips(root));
    observer.observe(document.body, {
      childList: true, subtree: true, attributes: true, attributeFilter: ["data-popup-open", "data-open"],
    });
    setReady(true);
    return () => {
      observer.disconnect();
      document.body.dir = previousDirection;
      useUIStore.setState({ isMobile, shortcutOverrides });
      useI18nStore.setState({ locale, dictionary });
    };
  }, []);
  if (!ready) return null;
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <div dir="ltr" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 48, padding: "16px 160px 64px" }}>
          {contextZoneWindowButtonsStates.map((state) => <Row key={state.id} {...state} />)}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
