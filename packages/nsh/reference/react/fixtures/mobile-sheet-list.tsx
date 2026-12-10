import { useLayoutEffect, useRef } from "react";

import { Icon } from "@/components/icon/Icon";
import { MobileSheetRow, MobileSheetSearch, MobileSheetSection } from "@/components/ui/MobileSheetList";

import { sheetSections } from "../../../src/ui/mobile-sheet-list/mobile-sheet-list.states";

export function MobileSheetListFixture() {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    for (const section of sheetSections) {
      const group = node.querySelector(`[role="group"][aria-label="${section.title}"]`);
      if (group instanceof HTMLElement) group.dataset.testid = section.id;
      for (const row of section.rows) {
        const outer = node.querySelector(`[data-testid="${row.id}"]`)?.parentElement;
        if (outer) outer.dataset.testid = `${row.id}-row`;
      }
    }
  }, []);
  return (
    <div ref={root} style={{ display: "flex", flexDirection: "column", width: 360, padding: 16 }} className="bg-surface-elevated text-foreground">
      <div data-testid="sheet-search">
        <MobileSheetSearch
          value=""
          onChange={() => {}}
          placeholder="Search projects"
          actions={<button type="button" data-testid="search-action" aria-label="Add" className="flex size-7 items-center justify-center rounded-md text-muted-foreground"><Icon name="add" className="size-4" /></button>}
        />
      </div>
      <div className="px-2 pt-2">
        {sheetSections.map((section) => (
          <MobileSheetSection key={section.id} title={section.title} hint={section.hint}>
              {section.rows.map((row) => (
                <MobileSheetRow
                  key={row.id}
                  data-testid={row.id}
                  icon={row.icon}
                  meta={row.meta}
                  selected={row.selected}
                  destructive={row.destructive}
                  disabled={row.disabled}
                  action={row.action ? <button type="button" data-testid={`${row.id}-more`} aria-label="More" className="flex size-7 items-center justify-center rounded-md text-muted-foreground"><Icon name="more-2" className="size-4" /></button> : undefined}
                >
                  {row.label}
                </MobileSheetRow>
              ))}
          </MobileSheetSection>
        ))}
      </div>
    </div>
  );
}
