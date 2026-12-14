import { useLayoutEffect, useRef, useState } from "react";

import { SessionCostSettings } from "@/components/sections/openchamber/SessionCostSettings";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { DEFAULT_SESSION_COST_SETTINGS, writeSessionCostSettings } from "@/stores/useSessionCostSettingsStore";

import {
  sessionCostSettingsState,
  sessionCostSettingsStates,
  type SessionCostSettingsState,
} from "../../../src/ui/session-cost-settings.states";

function tag(element: Element | null | undefined, id: string) {
  if (element && element.getAttribute("data-testid") !== id) element.setAttribute("data-testid", id);
}

function tagThreshold(row: Element | undefined, id: string) {
  tag(row, `${id}-row`);
  const step = row?.lastElementChild?.firstElementChild?.firstElementChild;
  tag(step, id);
  tag(step?.children[0], `${id}-decrease`);
  const value = step?.children[1];
  tag(value, `${id}-${value?.tagName === "INPUT" ? "field" : "value"}`);
  tag(step?.children[2], `${id}-increase`);
  tag(step?.nextElementSibling, `${id}-unit`);
}

function CostFrame({ state }: { state: SessionCostSettingsState }) {
  const frame = useRef<HTMLDivElement>(null);
  const { locale } = useI18n();
  const ready = locale === state.locale;

  useLayoutEffect(() => {
    const root = frame.current;
    if (!root || !ready) return;
    const { id } = state;
    const update = () => {
      const section = root.firstElementChild;
      tag(section, id);
      const content = section?.lastElementChild;
      const enabled = content?.firstElementChild;
      const checkbox = enabled?.querySelector('[role="checkbox"]');
      const info = enabled?.querySelector('[data-slot="tooltip-trigger"]');
      tag(enabled, `${id}-enabled`);
      tag(checkbox, `${id}-enabled-checkbox`);
      const mark = checkbox?.querySelector("svg")?.parentElement;
      if (checkbox?.getAttribute("aria-checked") === "true") tag(mark, `${id}-enabled-checkbox-mark`);
      else mark?.removeAttribute("data-testid");
      tag(info, `${id}-enabled-info`);
      const thresholds = content?.lastElementChild;
      tagThreshold(thresholds?.children[0], `${id}-warn`);
      tagThreshold(thresholds?.children[1], `${id}-critical`);
      tag(thresholds?.querySelector('[role="alert"]'), `${id}-error`);

      const tooltip = document.querySelector('[data-slot="tooltip-content"]');
      if (tooltip) {
        tag(tooltip, `${id}-enabled-info-popup`);
        const portal = tooltip.parentElement?.parentElement;
        const fixture = document.getElementById("fixture");
        if (portal?.parentElement === document.body && fixture) fixture.append(portal);
      }
    };
    const observer = new MutationObserver(update);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-checked", "aria-describedby"],
    });
    update();
    return () => observer.disconnect();
  }, [ready, state]);

  return (
    <div style={{ padding: 16 }}>
      {ready && (
        <div ref={frame} data-testid={`${state.id}-frame`} dir={state.direction} style={{ width: state.width, containerType: "inline-size" }}>
          <SessionCostSettings />
        </div>
      )}
    </div>
  );
}

export function SessionCostSettingsFixture() {
  const [state] = useState(() => {
    const params = new URLSearchParams(location.search);
    const state = sessionCostSettingsState(params.get("state") ?? (location.hash.slice(1) || params.get("unit")) ?? undefined);
    window.__OPENCHAMBER_SURFACE__ = state.isMobile ? "mobile" : "desktop";
    writeSessionCostSettings(state.settings ?? DEFAULT_SESSION_COST_SETTINGS);
    return state;
  });

  useLayoutEffect(() => {
    if (useI18nStore.getState().locale !== state.locale) void useI18nStore.getState().setLocale(state.locale);
  }, [state.locale]);

  return (
    <I18nProvider>
      <TooltipProvider>
        <CostFrame state={state} />
      </TooltipProvider>
    </I18nProvider>
  );
}

export const sessionCostSettingsFixtures = sessionCostSettingsStates.map(({ id }) => [id, SessionCostSettingsFixture] as const);
