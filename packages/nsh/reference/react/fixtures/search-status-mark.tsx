import { Popover } from "@base-ui/react/popover";

import { SearchStatusMark } from "@/components/search/SearchStatusMark";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { omniSearchI18n } from "@/lib/i18n/messages/omni-search.i18n";
import { I18nContext } from "@/lib/i18n/react-context";

import { searchStatusMarkStates } from "../../../src/ui/search-status-mark.states";
import type { SearchStatusMarkState } from "../../../src/ui/search-status-mark.states";
import { Tag, Tagger } from "./tag";

const arabic = new Map<string, string>(Object.entries(omniSearchI18n.ar));

function StatusFrame({ state }: { state: SearchStatusMarkState }) {
  const i18n = useI18n();
  const { id, width, direction, locale, props } = state;
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ display: "flex", width }}>
      <I18nContext.Provider value={locale === "ar" ? {
        ...i18n,
        locale,
        direction,
        t: (key, params) => arabic.get(key) ?? i18n.t(key, params),
      } : i18n}>
        <Tag id={id}><SearchStatusMark {...props} /></Tag>
      </I18nContext.Provider>
    </div>
  );
}

function tagParts(root: HTMLElement) {
  for (const { id, direction } of searchStatusMarkStates) {
    const mark = root.querySelector(`[data-testid="${id}"]`);
    mark?.querySelector("svg")?.setAttribute("data-testid", `${id}-icon`);
    if (!mark?.hasAttribute("data-popup-open")) continue;
    const popup = root.querySelector('[data-slot="tooltip-content"][data-open]');
    popup?.setAttribute("data-testid", `${id}-tooltip`);
    popup?.setAttribute("dir", direction);
  }
}

export function SearchStatusMarkFixture() {
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <Tagger apply={tagParts} />
        <Popover.Root>
          <Popover.Portal keepMounted container={document.getElementById("fixture")}>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8, padding: "48px 256px" }}>
              {searchStatusMarkStates.map((state) => <StatusFrame key={state.id} state={state} />)}
            </div>
          </Popover.Portal>
        </Popover.Root>
      </TooltipProvider>
    </I18nProvider>
  );
}
