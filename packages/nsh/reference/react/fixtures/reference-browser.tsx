import { useCallback } from "react";

import { ReferenceBrowserList, ReferenceBrowserSearch, ReferenceBrowserTabs } from "@/components/references/ReferenceBrowser";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { referenceBrowserStates, referenceBrowserView } from "../../../src/ui/reference-browser.states";
import { PHONE_FRAME, usePhoneFrames } from "./phone";
import { Tag, Tagger } from "./tag";

const noop = () => {};

export function ReferenceBrowserFixture() {
  usePhoneFrames();
  const apply = useCallback((root: HTMLElement) => {
    for (const state of referenceBrowserStates) {
      const view = root.querySelector(`[data-testid="${state.id}"]`);
      if (!view) continue;
      view.querySelector("input")?.setAttribute("data-testid", `${state.id}-input`);
      view.querySelector('button[aria-label="Clear search"], button[title]')?.closest("div.absolute")?.querySelector("button")?.setAttribute("data-testid", `${state.id}-clear`);
      view.querySelector("[role=listbox]")?.setAttribute("data-testid", `${state.id}-listbox`);
    }
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {referenceBrowserStates.map((state) => {
            const browser = { ...referenceBrowserView(state.patch), searchRef: { current: null } };
            return (
              <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} className={state.patch.isMobile ? PHONE_FRAME : undefined} style={{ width: state.width }}>
                <Tag id={state.id}>
                  {state.part === "tabs" ? (
                    <ReferenceBrowserTabs browser={browser} />
                  ) : state.part === "search" ? (
                    <ReferenceBrowserSearch browser={browser} onKeyDown={noop} />
                  ) : (
                    <div>
                      <ReferenceBrowserList browser={browser} label="References" multiselectable={false} onOpenSettings={noop} />
                    </div>
                  )}
                </Tag>
              </div>
            );
          })}
        </div>
        <Tagger apply={apply} />
      </TooltipProvider>
    </I18nProvider>
  );
}
