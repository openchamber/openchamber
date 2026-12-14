import { useLayoutEffect, useState } from "react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { ChangesGroupHeader } from "@/components/views/git/ChangesGroupHeader";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { changesGroupHeaderStates } from "../../../src/ui/changes-group-header.states";
import type { ChangesGroupHeaderState } from "../../../src/ui/changes-group-header.states";

function HeaderFrame({ state }: { state: ChangesGroupHeaderState }) {
  const { id, width, contentWidth, direction, labels, props } = state;
  const { t } = useI18n();
  const staged = props.actionSymbol === "-";
  const [collapsed, setCollapsed] = useState(props.collapsed);

  return (
    <div data-testid={`${id}-frame`} dir={direction} style={{ width, containerType: "inline-size" }}>
      <div style={{ width: contentWidth ?? width }}>
        <ChangesGroupHeader
          {...props}
          title={labels?.title ?? t(staged ? "gitView.changes.stagedTitle" : "gitView.changes.title")}
          actionAllLabel={labels?.actionAllLabel ?? t(staged ? "gitView.changes.unstageAllAria" : "gitView.changes.stageAllAria")}
          collapsed={collapsed}
          onActionAll={() => undefined}
          onToggleCollapsed={() => setCollapsed((previous) => !previous)}
        />
      </div>
    </div>
  );
}

function HeaderTags() {
  useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    for (const { id } of changesGroupHeaderStates) {
      const row = root.querySelector(`[data-testid="${id}-frame"] > div > div`);
      const action = row?.querySelector('[data-slot="tooltip-trigger"] > button');
      const toggle = row?.querySelector("button[aria-expanded]");
      row?.setAttribute("data-testid", id);
      action?.setAttribute("data-testid", `${id}-action`);
      action?.querySelector("svg")?.setAttribute("data-testid", `${id}-action-icon`);
      toggle?.setAttribute("data-testid", `${id}-toggle`);
      toggle?.querySelector("h3")?.setAttribute("data-testid", `${id}-title`);
      toggle?.querySelector("span")?.setAttribute("data-testid", `${id}-count`);
      toggle?.querySelector("svg")?.setAttribute("data-testid", `${id}-chevron`);
    }

    const observer = new MutationObserver(() => {
      const trigger = root.querySelector('[data-slot="tooltip-trigger"][data-popup-open]');
      const actionID = trigger?.firstElementChild?.getAttribute("data-testid");
      if (!actionID) return;
      const describedBy = trigger?.getAttribute("aria-describedby");
      const popup = (describedBy ? document.getElementById(describedBy) : null)
        ?? document.querySelector('[data-slot="tooltip-content"]:not([data-ending-style])');
      if (!popup) return;
      popup.setAttribute("data-testid", actionID.replace(/-action$/, "-tooltip"));
      const portal = popup.closest("body > div");
      if (portal && portal !== root) root.append(portal);
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-popup-open"] });
    return () => observer.disconnect();
  }, []);
  return null;
}

export function ChangesGroupHeaderFixture() {
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: "48px 16px 16px" }}>
          {changesGroupHeaderStates.map((state) => <HeaderFrame key={state.id} state={state} />)}
        </div>
        <HeaderTags />
      </TooltipProvider>
    </I18nProvider>
  );
}
