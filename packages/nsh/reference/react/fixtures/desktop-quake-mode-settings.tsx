import * as React from "react";

import { DesktopQuakeModeSettings } from "@/components/sections/openchamber/DesktopQuakeModeSettings";
import type { DesktopQuakeMode } from "@/components/sections/openchamber/useDesktopQuakeMode";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import { desktopQuakeModeSettingsStates, type DesktopQuakeModeSettingsState } from "../../../src/ui/desktop-quake-mode-settings.states";
import { Tag, Tagger } from "./tag";

useUIStore.setState({ shortcutOverrides: {} });
Object.defineProperty(navigator, "userAgent", { configurable: true, value: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" });

const HEIGHT_BY_TITLE = new Map([
  ["30%", "0.3"],
  ["35%", "0.35"],
  ["40%", "0.4"],
  ["45%", "0.45"],
  ["50%", "0.5"],
  ["60%", "0.6"],
  ["100%", "1"],
]);

function SelectPopups() {
  React.useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    const adopt = () => {
      for (const child of [...document.body.children]) {
        if (child === fixture || child.tagName === "SCRIPT") continue;
        if (child.querySelector('[role="option"]') || child.querySelector("[data-testid]")) fixture.append(child);
      }
    };
    adopt();
    const observer = new MutationObserver(adopt);
    observer.observe(document.body, { childList: true });
    return () => observer.disconnect();
  }, []);
  return null;
}

const quakeFor = (state: DesktopQuakeModeSettingsState): DesktopQuakeMode => ({
  ...state.quake,
  setEnabled: () => undefined,
  setHeight: () => undefined,
  saveShortcut: async () => true,
  release: () => undefined,
});

const tagParts = (root: HTMLElement) => {
  for (const { id } of desktopQuakeModeSettingsStates) {
    const unit = root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    if (!unit) continue;
    const tag = (element: Element | null | undefined, part: string) => {
      if (element && element.getAttribute("data-testid") !== `${id}-${part}`) element.setAttribute("data-testid", `${id}-${part}`);
    };
    tag(unit.querySelector('[data-settings-item="sessions.desktop-quake-mode"]'), "enabled");
    const rows = [...unit.children].slice(1);
    tag(rows[0], "shortcut");
    tag(rows[1], "height");
    tag(rows[0]?.querySelector("kbd"), "combo");
    tag(rows[0]?.querySelector("span.block"), "inactive");
    const buttons = rows[0]?.querySelectorAll("button") ?? [];
    for (const button of buttons) {
      if (button.textContent === "Edit") tag(button, "edit");
      if (button.textContent === "Reset") tag(button, "reset");
    }
    tag(rows[1]?.querySelector('[data-slot="select-trigger"]'), "height-select");
  }

  const openTrigger = root.querySelector('[data-slot="select-trigger"][aria-expanded="true"]');
  const frame = openTrigger?.closest('[data-testid$="-frame"]');
  const stateId = frame?.getAttribute("data-testid")?.replace(/-frame$/, "");
  if (!stateId) return;
  for (const option of root.querySelectorAll('[role="option"]')) {
    const value = HEIGHT_BY_TITLE.get((option.textContent ?? "").trim());
    if (value && option.getAttribute("data-testid") !== `${stateId}-item-${value}`) option.setAttribute("data-testid", `${stateId}-item-${value}`);
  }
};

export function DesktopQuakeModeSettingsFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <SelectPopups />
        <Tagger apply={tagParts} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {desktopQuakeModeSettingsStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <Tag id={state.id}>
                <div>
                  <DesktopQuakeModeSettings quake={quakeFor(state)} miniChatCombo={state.miniChatCombo} onReleaseMiniChatShortcut={() => undefined} />
                </div>
              </Tag>
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
