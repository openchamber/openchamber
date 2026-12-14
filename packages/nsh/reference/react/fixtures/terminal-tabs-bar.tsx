import { useLayoutEffect, useState } from "react";

import { Icon } from "@/components/icon/Icon";
import { TerminalTabsBar } from "@/components/terminal/TerminalTabsBar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { terminalTabsBarDeviceVariant, terminalTabsBarStates } from "../../../src/ui/terminal-tabs-bar.states";
import type { TerminalTabsBarDeviceVariant } from "../../../src/ui/terminal-tabs-bar.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const tag = (element: Element | null | undefined, testID: string) => {
  if (element && element.getAttribute("data-testid") !== testID) element.setAttribute("data-testid", testID);
};

const tagAll = (root: HTMLElement) => {
  for (const state of terminalTabsBarStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    if (!frame) continue;
    tag(frame.firstElementChild, state.id);
    if (!frame.querySelector('[role="tablist"]')) {
      const trigger = frame.firstElementChild?.querySelector("button");
      tag(trigger, `${state.id}-sheet`);
      tag(trigger?.querySelector(".tabular-nums"), `${state.id}-sheet-count`);
      continue;
    }
    const strip = frame.firstElementChild?.firstElementChild;
    tag(strip, `${state.id}-strip`);
    tag(frame.querySelector('[role="tablist"]'), `${state.id}-strip-list`);
    frame.querySelectorAll("[data-sortable-tab-id]").forEach((wrapper) => {
      const id = `${state.id}-strip-${wrapper.getAttribute("data-sortable-tab-id")}`;
      tag(wrapper.querySelector('[role="tab"]'), id);
      tag(wrapper.querySelector('[aria-label^="Close "]'), `${id}-close`);
    });
    tag(frame.querySelector(":scope > button, :scope > span > button"), `${state.id}-new`);
  }
};

function TagNewTabTooltip() {
  useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    const run = () => {
      const open = [...document.querySelectorAll<HTMLElement>("#fixture [data-popup-open]")].flatMap((trigger) => {
        const button = trigger.matches("[data-testid$='-new']") ? trigger : trigger.querySelector<HTMLElement>("[data-testid$='-new']");
        return button ? [button] : [];
      });
      for (const popup of document.querySelectorAll<HTMLElement>('[data-slot="tooltip-content"]')) {
        if (!popup.hasAttribute("data-open") || open.length !== 1) {
          delete popup.dataset.testid;
          continue;
        }
        popup.dataset.testid = `${open[0].dataset.testid}-tooltip`;
        const portal = popup.closest("body > *");
        if (fixture && portal && portal !== fixture) fixture.append(portal);
      }
    };
    const observer = new MutationObserver(run);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-popup-open", "data-open", "data-closed"] });
    run();
    return () => observer.disconnect();
  }, []);
  return null;
}

function useDeviceFacts(variant: TerminalTabsBarDeviceVariant | undefined) {
  const [ready, setReady] = useState(variant === undefined);
  useLayoutEffect(() => {
    if (!variant) return;
    const surface = window.__OPENCHAMBER_SURFACE__;
    window.__OPENCHAMBER_SURFACE__ = variant.device === "phone" ? "mobile" : "desktop";
    if (variant.device === "tablet") Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, get: () => 5 });
    setReady(true);
    return () => {
      window.__OPENCHAMBER_SURFACE__ = surface;
      if (variant.device === "tablet") Reflect.deleteProperty(navigator, "maxTouchPoints");
    };
  }, [variant]);
  return ready;
}

export function TerminalTabsBarFixture() {
  const params = new URLSearchParams(location.search);
  const variant = terminalTabsBarDeviceVariant(params.get("device"), params.get("unit"));
  const ready = useDeviceFacts(variant);
  if (!ready) return null;
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {terminalTabsBarStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ display: "flex", alignItems: "center", width: state.width, height: state.height }}>
              <TerminalTabsBar
                tabs={state.tabs.map((tab) => ({ ...tab, icon: <Icon name="terminal-box" className="size-4" /> }))}
                activeId={state.activeId}
                inPanelHeader={state.inPanelHeader}
                onSelect={() => undefined}
                onClose={() => undefined}
                onReorder={() => undefined}
                onRename={() => undefined}
                onCreate={() => undefined}
                tabContextMenu={undefined}
                onTabDragOut={undefined}
              />
            </div>
          ))}
          <Tagger apply={tagAll} />
          <TagNewTabTooltip />
          <PortalsInFixture />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
