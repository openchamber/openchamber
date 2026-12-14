import { useCallback } from "react";

import { ComposerFloatingPanel } from "@/components/chat/composer/ui/ComposerFloatingPanel";
import { I18nProvider } from "@/lib/i18n";

import { COMPOSER_FLOATING_FRAME_HEIGHT, composerFloatingPanelStates } from "../../../src/ui/composer-floating-panel.states";
import { Tagger } from "./tag";

export function ComposerFloatingPanelFixture() {
  const apply = useCallback((root: HTMLElement) => {
    for (const state of composerFloatingPanelStates) {
      const anchor = root.querySelector(`[data-testid="${state.id}-anchor"]`);
      const panel = anchor?.firstElementChild;
      if (!panel) continue;
      panel.setAttribute("data-testid", state.id);
      const surface = panel.querySelector(".oc-glass-popover");
      surface?.setAttribute("data-testid", `${state.id}-surface`);
      surface?.firstElementChild?.setAttribute("data-testid", `${state.id}-header`);
    }
  }, []);
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {composerFloatingPanelStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, height: COMPOSER_FLOATING_FRAME_HEIGHT, display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
            <div data-testid={`${state.id}-anchor`} className="relative h-10 w-full">
              <ComposerFloatingPanel
                header={<span className="typography-ui-label font-medium">{state.title}</span>}
                compact={state.compact}
                role={state.role}
                ariaLabel={state.title}
                maxHeight={state.maxHeight}
              >
                {state.rows.length ? (
                  <div className="flex flex-col px-1.5 pb-1.5">
                    {state.rows.map((row, index) => (
                      <div key={row} data-testid={`${state.id}-row-${index}`} className="rounded-md px-1.5 py-1 typography-ui-label">{row}</div>
                    ))}
                  </div>
                ) : undefined}
              </ComposerFloatingPanel>
            </div>
          </div>
        ))}
      </div>
      <Tagger apply={apply} />
    </I18nProvider>
  );
}
