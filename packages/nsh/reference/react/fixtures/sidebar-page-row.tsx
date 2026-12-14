import { SidebarPageRow } from "@/components/session/sidebar/pages/SidebarPageRow";
import type { SidebarPage } from "@/components/session/sidebar/pages/useSidebarPages";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { sidebarPageRowStates } from "../../../src/ui/sidebar-page-row.states";
import { Tagger } from "./tag";

const noop = () => undefined;

function tagRows(root: HTMLElement) {
  for (const state of sidebarPageRowStates) {
    root.querySelector(`[data-testid="${state.id}-frame"]`)?.querySelector("button")?.setAttribute("data-testid", state.id);
  }
}

const pageOf = (state: (typeof sidebarPageRowStates)[number]): SidebarPage => ({
  id: state.id,
  label: state.label,
  icon: state.icon === "flow-chart" ? "flow-chart" : state.icon === "global" ? "global" : "sticky-note",
  iconSrc: null,
  open: state.open,
  toggle: noop,
  shortcut: state.shortcut === "open_archive" ? "open_archive" : null,
});

export function SidebarPageRowFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagRows} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {sidebarPageRowStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, display: "flex", flexDirection: "column" }}>
              <SidebarPageRow page={pageOf(state)} />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
