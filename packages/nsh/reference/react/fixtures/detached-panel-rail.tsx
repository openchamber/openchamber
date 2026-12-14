import { useLayoutEffect } from "react";

import { DetachedPanelRail } from "@/components/layout/DetachedPanelRail";
import { detachContextPanel, startContextWindowOwner } from "@/lib/contextWindow/owner";
import { useContextWindowStore } from "@/lib/contextWindow/store";
import { formatMessage, I18nProvider, useI18n } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/fr";
import { I18nContext } from "@/lib/i18n/react-context";

import { detachedPanelRailActions, detachedPanelRailFrame, detachedPanelRailLocale, detachedPanelRailStates } from "../../../src/ui/detached-panel-rail.states";

function Tags() {
  useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    const tag = () => {
      const tooltips = [...document.querySelectorAll('[data-slot="tooltip-content"][data-open]')];
      for (const { id } of detachedPanelRailStates) {
        const nav = fixture.querySelector(`[data-testid="${id}-frame"] > nav`);
        nav?.setAttribute("data-testid", id);
        detachedPanelRailActions.forEach((action, index) => {
          const button = nav?.querySelectorAll("button")[index];
          const buttonId = `${id}-${action}`;
          button?.setAttribute("data-testid", buttonId);
          button?.querySelector("svg")?.setAttribute("data-testid", `${buttonId}-icon`);
          if (!button?.hasAttribute("data-popup-open")) return;
          const label = button.getAttribute("aria-label");
          const tooltip = tooltips.find((element) => element.textContent === label
            && (!element.hasAttribute("data-testid") || element.getAttribute("data-testid") === `${buttonId}-tooltip`));
          if (!tooltip) return;
          tooltip.setAttribute("data-testid", `${buttonId}-tooltip`);
          const portal = tooltip.closest("body > *");
          if (portal && portal !== fixture) fixture.append(portal);
        });
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-popup-open", "data-open"] });
    tag();
    return () => observer.disconnect();
  }, []);
  return null;
}

function Rails() {
  const i18n = useI18n();
  const { top, start, end, bottom, gap } = detachedPanelRailFrame;
  useLayoutEffect(() => {
    if (new URLSearchParams(location.search).get("noWindowOwner") === "true") return;
    const saved = useContextWindowStore.getState();
    const open = window.open;
    let closed = false;
    const panel: Window = Object.create(window, {
      closed: { get: () => closed },
      close: { value: () => { closed = true; } },
      focus: { value: () => undefined },
    });
    window.open = () => panel;
    const stop = startContextWindowOwner();
    void detachContextPanel();
    return () => {
      stop();
      window.open = open;
      useContextWindowStore.setState(saved);
    };
  }, []);
  return (
    <I18nContext.Provider value={{ ...i18n, locale: detachedPanelRailLocale, t: (key, params) => formatMessage(dict, key, params) }}>
      <Tags />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap, padding: `${top}px ${end}px ${bottom}px ${start}px` }}>
        {detachedPanelRailStates.map(({ id, width, height, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, height }}>
            <DetachedPanelRail {...props} />
          </div>
        ))}
      </div>
    </I18nContext.Provider>
  );
}

export function DetachedPanelRailFixture() {
  return <I18nProvider><Rails /></I18nProvider>;
}
