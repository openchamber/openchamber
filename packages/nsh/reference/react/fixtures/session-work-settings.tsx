import { useLayoutEffect, useRef, useState } from "react";

import { SessionWorkSettings } from "@/components/sections/openchamber/SessionWorkSettings";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as ar } from "@/lib/i18n/messages/ar";
import { dict as en } from "@/lib/i18n/messages/en";
import { useRoutingStore } from "@/stores/useRoutingStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useUIStore } from "@/stores/useUIStore";
import { SESSION_WORK_AUTO_DONE_DAY_OPTIONS } from "@/sync/session-work-auto-done";

import { sessionWorkSettingsState } from "../../../src/ui/session-work-settings.states";
import type { SessionWorkSettingsState } from "../../../src/ui/session-work-settings.states";

const ITEMS = [
  ["sessions.show-chats", "show-chats"],
  ["sessions.show-subagents", "show-subagents"],
  ["sessions.work-enabled", "work-enabled"],
  ["sessions.work-done-hint", "done-hint"],
  ["sessions.work-auto-done", "auto-done-row"],
] as const;

function prepareState(state: SessionWorkSettingsState) {
  Object.assign(window, { __VSCODE_CONFIG__: state.vscodeRuntime ? { panelType: "settings" } : undefined });
  useUIStore.setState({
    sessionWorkEnabled: state.workEnabled,
    sessionDoneHintEnabled: state.doneHintEnabled,
    sessionWorkAutoDoneDays: state.autoDoneDays,
  });
  useSessionDisplayStore.setState({
    showChatsSection: state.showChatsSection,
    showSubagentSessions: state.showSubagentSessions,
  });
  useRoutingStore.setState({
    available: state.access !== "unavailable",
    jevAvailable: state.access === "ready",
    enterpriseMode: state.access === "enterprise",
  });
  useI18nStore.setState({ locale: state.locale, dictionary: state.locale === "ar" ? ar : en });
}

function tag(frame: HTMLDivElement, id: string) {
  const section = frame.querySelector('[data-settings-item="sessions.work"]');
  section?.setAttribute("data-testid", id);
  for (const [item, part] of ITEMS) {
    const row = section?.querySelector(`[data-settings-item="${item}"]`);
    row?.setAttribute("data-testid", `${id}-${part}`);
    row?.querySelector('[role="checkbox"]')?.setAttribute("data-testid", `${id}-${part}-checkbox`);
    const info = row?.querySelector('[data-slot="tooltip-trigger"]');
    info?.setAttribute("data-testid", `${id}-${part}-info`);
    const description = info?.getAttribute("aria-describedby");
    if (description) document.getElementById(description)?.setAttribute("data-testid", `${id}-${part}-info-content`);
  }

  const access = section?.querySelector('[data-settings-item="sessions.work-done-hint"] > div:last-child > p');
  access?.setAttribute("data-testid", `${id}-access`);
  access?.querySelector("button")?.setAttribute("data-testid", `${id}-access-action`);
  section?.querySelector('[data-slot="select-trigger"]')?.setAttribute("data-testid", `${id}-auto-done`);

  const options = new Set<number>(SESSION_WORK_AUTO_DONE_DAY_OPTIONS);
  const days = useUIStore.getState().sessionWorkAutoDoneDays;
  if (days > 0) options.add(days);
  const ordered = [...options].sort((a, b) => a - b);
  document.querySelectorAll('[data-slot="select-content"] [data-slot="select-item"]').forEach((item, index) => {
    item.setAttribute("data-testid", `${id}-auto-done-item-${ordered[index]}`);
  });
}

function Frame({ state }: { state: SessionWorkSettingsState }) {
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    const apply = () => tag(element, state.id);
    const observer = new MutationObserver(apply);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-describedby"] });
    apply();
    return () => observer.disconnect();
  }, [state.id]);

  return (
    <div ref={frame} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
      <SessionWorkSettings />
    </div>
  );
}

export function SessionWorkSettingsFixture() {
  const [state, setState] = useState<SessionWorkSettingsState>();
  useLayoutEffect(() => {
    const selectState = () => {
      const next = sessionWorkSettingsState(location.hash.slice(1));
      prepareState(next);
      setState(next);
    };
    selectState();
    window.addEventListener("hashchange", selectState);
    return () => {
      window.removeEventListener("hashchange", selectState);
      Object.assign(window, { __VSCODE_CONFIG__: undefined });
    };
  }, []);

  return (
    <I18nProvider>
      <TooltipProvider>
        <div dir="ltr" className="inline-flex items-start bg-background p-4 text-foreground">
          {state ? <Frame key={state.id} state={state} /> : null}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
