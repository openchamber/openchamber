import { useState } from "react";

import { SettingsSortableVisibilityList } from "@/components/sections/shared/SettingsSortableVisibilityList";
import { I18nProvider } from "@/lib/i18n";

import {
  SORTABLE_DRAG_INSTRUCTIONS,
  SORTABLE_SETTINGS_PREFIX,
  settingsSortableVisibilityListStates,
  sortableCheckID,
  sortableDividerID,
  sortableHandleID,
  sortableRowID,
  sortableTooltipID,
} from "../../../src/ui/settings-sortable-visibility-list.states";
import type { SettingsSortableVisibilityListState } from "../../../src/ui/settings-sortable-visibility-list.states";
import { PortalsInFixture } from "./portals";
import { Tag, Tagger } from "./tag";

function List({ state }: { state: SettingsSortableVisibilityListState }) {
  const [items, setItems] = useState(() => state.items.map((item) => ({ ...item })));
  return (
    <SettingsSortableVisibilityList
      items={items}
      settingsItemPrefix={SORTABLE_SETTINGS_PREFIX}
      dragInstructions={SORTABLE_DRAG_INSTRUCTIONS}
      onVisibleChange={(id, visible) => setItems((current) => current.map((entry) => (entry.id === id ? { ...entry, visible } : entry)))}
      onReorder={(ids) => setItems((current) => ids.flatMap((id) => current.filter((entry) => entry.id === id)))}
      onDraggingChange={() => undefined}
    />
  );
}

function tag(root: HTMLElement) {
  for (const state of settingsSortableVisibilityListStates) {
    const list = root.querySelector(`[data-testid="${state.id}"]`);
    if (!list) continue;
    for (const row of [...list.children]) {
      const check = row.querySelector("[data-settings-item]");
      const item = check?.getAttribute("data-settings-item")?.slice(SORTABLE_SETTINGS_PREFIX.length);
      if (!item) continue;
      row.setAttribute("data-testid", sortableRowID(state.id, item));
      check?.setAttribute("data-testid", sortableCheckID(state.id, item));
      row.querySelector("button")?.setAttribute("data-testid", sortableHandleID(state.id, item));
      row.querySelector(':scope > [aria-hidden="true"]')?.setAttribute("data-testid", sortableDividerID(state.id, item));
    }
  }
  const tooltip = root.querySelector('[data-slot="tooltip-content"]');
  const base = settingsSortableVisibilityListStates[0];
  const hovered = base?.items.find((item) => tooltip?.textContent?.includes(item.label));
  if (tooltip && base && hovered) tooltip.setAttribute("data-testid", sortableTooltipID(base.id, hovered.id));
}

export function SettingsSortableVisibilityListFixture() {
  return (
    <I18nProvider>
      <PortalsInFixture />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {settingsSortableVisibilityListStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
            <Tag id={state.id}>
              <List state={state} />
            </Tag>
          </div>
        ))}
      </div>
      <Tagger apply={tag} />
    </I18nProvider>
  );
}
