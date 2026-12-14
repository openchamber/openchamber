import { DirectionProvider } from "@base-ui/react/direction-provider";
import { useLayoutEffect, useState } from "react";

import { SessionRetentionSettings } from "@/components/sections/openchamber/SessionRetentionSettings";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { dict as english } from "@/lib/i18n/messages/en";

import { retentionColumns, type RetentionState } from "../../../src/ui/session-retention-settings.states";
import { RetentionFixtureContext, retentionFixtureStores } from "./session-retention-settings-store";

const controls = new Map([
  ["sessions.deletion-dialog", "deletion-dialog"],
  ["sessions.auto-cleanup", "auto-cleanup"],
  ["sessions.retention-include-in-work", "include-in-work"],
  ["sessions.retention-only-archived", "target"],
  ["sessions.retention-period", "period"],
  ["sessions.retention-action", "action"],
]);

function RetentionFrame({ state }: { state: RetentionState }) {
  const [stores] = useState(() => retentionFixtureStores(state));
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, containerType: "inline-size" }}>
      <DirectionProvider direction={state.direction}>
        <RetentionFixtureContext.Provider value={stores}>
          <SessionRetentionSettings />
        </RetentionFixtureContext.Provider>
      </DirectionProvider>
    </div>
  );
}

function attachIds(root: HTMLElement, state: RetentionState) {
  const section = root.querySelector(`[data-testid="${state.id}-frame"] section`);
  if (!section) return;
  const set = (element: Element | null | undefined, part?: string) =>
    element?.setAttribute("data-testid", part ? `${state.id}-${part}` : state.id);

  set(section);
  set(section.querySelector("header button, :scope > div:first-child button"), "section-info");
  for (const [anchor, part] of controls) {
    const row = section.querySelector(`[data-settings-item="${anchor}"]`);
    set(row, part);
    set(row?.querySelector("[role=checkbox]"), `${part}-checkbox`);
    if (part === "include-in-work" || part === "target") {
      set(row?.querySelector("button[aria-expanded]"), `${part}-info`);
    }
  }
  for (const [part, group, parts] of [
    ["target", "targets", ["unarchived", "archived"]],
    ["action", "actions", ["archive", "delete"]],
  ] as const) {
    const chips = section.querySelector(`[data-testid="${state.id}-${part}"] [role=group]`);
    set(chips, group);
    const buttons = chips?.querySelectorAll("button");
    parts.forEach((name, index) => set(buttons?.[index], name));
  }

  const period = section.querySelector(`[data-testid="${state.id}-period"]`);
  const step = period?.querySelector("button");
  const stepper = step?.parentElement;
  set(stepper, "days");
  set(step, "days-decrease");
  set(stepper?.lastElementChild, "days-increase");
  set(stepper?.querySelector("input"), "days-field");
  set(stepper?.nextElementSibling, "days-unit");
  if (state.mobile) set(stepper?.querySelector("[aria-live]"), "days-value");
  set(period?.querySelector("button[title]"), "reset");
  const manual = section.querySelector(":scope > div:last-child > div:last-child > div:last-child");
  set(manual, "manual");
  set(manual?.querySelector("button"), "cleanup");
  set(manual?.querySelector("[aria-live]"), "eligible");
}

export function SessionRetentionSettingsFixture() {
  const params = new URLSearchParams(location.search);
  const language = params.get("locale") === "en" ? "en" : "ar";
  const selected = params.get("case");
  const columns = selected
    ? retentionColumns.map((column) => column.filter(({ id }) => id === selected)).filter((column) => column.length)
    : retentionColumns;
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    useI18nStore.setState({ locale: language, dictionary: language === "ar" ? arabic : english });
    setReady(true);
  }, [language]);

  useLayoutEffect(() => {
    if (!ready) return;
    const root = document.getElementById("fixture");
    if (!root) return;
    for (const state of columns.flat()) attachIds(root, state);

    const tagOverlays = () => {
      const trigger = root.querySelector<HTMLElement>("[data-testid$='-info'][aria-expanded=true]");
      const popup = document.querySelector("[data-slot=tooltip-content][data-open]");
      if (trigger && popup) popup.setAttribute("data-testid", `${trigger.dataset.testid}-popup`);
      const toasts = [...document.querySelectorAll("[data-sonner-toast]")].reverse();
      toasts.forEach((element, index) => {
        const id = `session-retention-settings-toast-${index + 1}`;
        element.setAttribute("data-testid", id);
        for (const [attribute, part] of [
          ["data-title", "title"], ["data-icon", "icon"], ["data-button", "action"], ["data-close-button", "close"],
        ]) {
          element.querySelector(`[${attribute}]`)?.setAttribute("data-testid", `${id}-${part}`);
        }
      });
    };
    const observer = new MutationObserver(tagOverlays);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-open", "aria-expanded"] });
    tagOverlays();
    return () => observer.disconnect();
  }, [columns, ready]);

  if (!ready) return null;
  return (
    <I18nProvider>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16, direction: "ltr" }}>
        {columns.map((column) => (
          <div key={column[0].id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
            {column.map((state) => <RetentionFrame key={state.id} state={state} />)}
          </div>
        ))}
      </div>
      <Toaster offset={24} />
    </I18nProvider>
  );
}
