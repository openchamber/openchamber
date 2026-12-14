import { SpaceRow } from "@/components/session/spaces/SpaceRow";
import { I18nProvider } from "@/lib/i18n";

import { spaceRowStates } from "../../../src/ui/space-row.states";
import { Tagger } from "./tag";

const tagRows = (root: HTMLElement) => {
  for (const state of spaceRowStates) {
    const row = root.querySelector(`[data-testid="${state.id}-frame"] [data-space-row]`);
    if (!row) continue;
    row.setAttribute("data-testid", state.id);
    const tag = (element: Element | null | undefined, part: string) => element?.setAttribute("data-testid", `${state.id}-${part}`);
    const line = row.querySelector(".flex-wrap");
    tag(line?.querySelector("p"), "name");
    tag(line?.querySelector("span.typography-meta"), "meta");
    tag(line?.querySelector("span.rounded"), "network");
    tag(row.querySelector("p.break-all"), "folder");
    tag(row.querySelector('button[aria-label^="Actions for"]:not([aria-haspopup])'), "sheet");
  }
};

export function SpaceRowFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tagRows} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {spaceRowStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
            <SpaceRow entry={state.entry} actions={state.actions} showFolder={state.showFolder} />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
