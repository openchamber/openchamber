import { useState } from "react";

import { KeyboardShortcutsSettings } from "@/components/sections/openchamber/KeyboardShortcutsSettings";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import { KEYBOARD_SHORTCUT_OVERRIDES, keyboardShortcutsSettingsStates } from "../../../src/ui/keyboard-shortcuts-settings.states";
import { Tag, Tagger } from "./tag";

const CATEGORY_TITLES = new Map([
  ["Session controls", "session"],
  ["Models & agents", "models"],
  ["Panels & tools", "panels"],
  ["Navigation", "navigation"],
  ["Application", "application"],
]);

const tagParts = (root: HTMLElement) => {
  for (const { id } of keyboardShortcutsSettingsStates) {
    const unit = root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    if (!unit) continue;
    const tag = (element: Element | null | undefined, part: string) => {
      if (element && element.getAttribute("data-testid") !== `${id}-${part}`) element.setAttribute("data-testid", `${id}-${part}`);
    };
    const input = unit.querySelector("input");
    tag(input?.parentElement, "search-row");
    tag(input, "search");
    tag(unit.querySelector('button[aria-label="Find by key"]'), "find-by-key");
    tag(unit.querySelector('button[aria-label="Clear search"]'), "clear-search");
    tag(unit.querySelector("kbd.pointer-events-none"), "key-filter");
    tag(input?.parentElement?.querySelector("span.me-1"), "recording");
    tag(unit.querySelector('[role="radiogroup"]'), "filter");
    tag([...unit.querySelectorAll("button")].find((button) => button.textContent === "Reset all"), "reset-all");
    tag([...unit.querySelectorAll("p")].find((paragraph) => paragraph.textContent?.startsWith("Nothing matches")), "no-matches");
    for (const section of unit.querySelectorAll("section")) {
      const category = CATEGORY_TITLES.get(section.querySelector("h2")?.textContent ?? "");
      if (category) tag(section, `category-${category}`);
    }
    for (const row of unit.querySelectorAll<HTMLElement>('[data-settings-item^="shortcuts.action."]')) {
      const action = row.dataset.settingsItem?.slice("shortcuts.action.".length) ?? "";
      tag(row, `row-${action}`);
      tag(row.querySelector("kbd"), `binding-${action}`);
      const buttons = row.querySelectorAll("button");
      tag(buttons[0], `edit-${action}`);
      tag(buttons[1], buttons[1]?.textContent === "Reset" ? `reset-${action}` : `clear-${action}`);
    }
  }
};

export function KeyboardShortcutsSettingsFixture() {
  useState(() => {
    useUIStore.setState({ shortcutOverrides: { ...KEYBOARD_SHORTCUT_OVERRIDES }, overviewFeatureAvailable: false });
    return null;
  });
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagParts} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {keyboardShortcutsSettingsStates.map(({ id, width, direction }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
              <Tag id={id}>
                <div className="[&>section:first-of-type]:border-t-0 [&>section:first-of-type]:pt-0">
                  <KeyboardShortcutsSettings />
                </div>
              </Tag>
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
