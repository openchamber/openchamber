import { GuestToolTable } from "@/components/chat/message/parts/GuestToolTable";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";
import { useUIStore } from "@/stores/useUIStore";

import { guestToolTableFixtureColumns, guestToolTableStates } from "../../../src/ui/guest-tool-table.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of guestToolTableStates) {
    const table = root.querySelector(`[data-testid="${id}-frame"] table`);
    if (!(table instanceof HTMLTableElement)) continue;
    const viewport = table.parentElement;
    const tile = viewport?.parentElement;
    tile?.parentElement?.setAttribute("data-testid", id);
    tile?.setAttribute("data-testid", `${id}-tile`);
    viewport?.setAttribute("data-testid", `${id}-viewport`);
    tile?.nextElementSibling?.setAttribute("data-testid", `${id}-more`);
    tile?.querySelector('[data-overlay-scrollbar-thumb="horizontal"]')?.setAttribute("data-testid", `${id}-thumb`);
    table.dataset.testid = `${id}-table`;
    for (const [index, row] of Array.from(table.rows).entries()) {
      const rowID = `${id}-${index === 0 ? "header" : `row-${index - 1}`}`;
      row.dataset.testid = rowID;
      for (const [column, cell] of Array.from(row.cells).entries()) {
        cell.dataset.testid = `${rowID}-cell-${column}`;
      }
    }
  }
}

export function GuestToolTableFixture() {
  const store = useI18nStore.getState();
  if (store.locale !== "fr") useI18nStore.setState({ locale: "fr", dictionary: french });
  if (useUIStore.getState().alwaysShowScrollbars) useUIStore.getState().setAlwaysShowScrollbars(false);
  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {guestToolTableFixtureColumns.map((states, index) => (
          <div key={index} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
            {states.map(({ id, width, frameHeight, direction, props }) => (
              <div
                key={id}
                dir={direction}
                data-testid={`${id}-frame`}
                style={frameHeight === undefined ? { width } : {
                  width, height: frameHeight, display: "flex", flexDirection: "column", justifyContent: "flex-end", overflow: "hidden",
                }}
              >
                <GuestToolTable {...props} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
