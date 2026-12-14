import { RunSidebarRow } from "@/components/session/sidebar/sessions/RunSidebarRow";
import { I18nProvider } from "@/lib/i18n";

import { runSidebarRowStates } from "../../../src/ui/run-sidebar-row.states";
import { Tagger } from "./tag";

const noop = () => undefined;

const tag = (root: HTMLElement) => {
  for (const state of runSidebarRowStates) {
    const row = root.querySelector(`[data-testid="${state.id}-frame"] [data-run-row]`);
    if (!row) continue;
    const set = (element: Element | null | undefined, part: string) => element?.setAttribute("data-testid", part ? `${state.id}-${part}` : state.id);
    set(row, "");
    set(row.querySelector(':scope > [role="button"]'), "open");
    set(row.querySelector(":scope > div.absolute"), "actions");
    set(row.querySelector(":scope > div.absolute button[aria-haspopup]") ?? row.querySelector(":scope > div.absolute button:last-child"), "menu-trigger");
    if (!state.detailed) set(row.querySelector("span.truncate"), "title");
  }
};

export function RunSidebarRowFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }} className="bg-sidebar">
        {runSidebarRowStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
            <RunSidebarRow
              run={state.run}
              depth={state.depth}
              laneNodes={[]}
              blockingSessionIds={[]}
              detailed={state.detailed}
              projectId={null}
              projectLabel={state.projectLabel}
              mixed={state.mixed}
              expansionKey={state.run.key}
              expanded={false}
              alwaysShowActions={state.alwaysShowActions}
              toggleParent={noop}
            />
          </div>
        ))}
      </div>
      <Tagger apply={tag} />
    </I18nProvider>
  );
}
