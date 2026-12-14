import { useWorkingHeaderControls } from "@/components/views/git/useWorkingHeaderControls";
import { I18nProvider } from "@/lib/i18n";
import { TooltipProvider } from "@/components/ui/tooltip";

import { useWorkingHeaderControlsStates } from "../../../src/ui/use-working-header-controls.states";
import type { UseWorkingHeaderControlsState } from "../../../src/ui/use-working-header-controls.states";
import { PortalsInFixture } from "./portals";

const noop = () => undefined;

function HeaderFrame({ state }: { state: UseWorkingHeaderControlsState }) {
  const { id, width, direction, ...options } = state;
  const { scopeControl, trailingControls } = useWorkingHeaderControls({
    ...options,
    onScopeChange: noop,
    onChangeUnreviewedOnly: noop,
    onChangeShowAllRepositories: noop,
    onToggleWrapLines: noop,
    onToggleHideWhitespace: noop,
    onLayoutChange: noop,
    onToggleExpandCollapseAll: noop,
  });
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ width }}>
      <div data-testid={id} className="flex h-9 w-full min-w-0 items-center justify-between gap-2 px-2">
        <div className="flex min-w-0 items-center" ref={(element) => element?.querySelector("button")?.setAttribute("data-testid", `${id}-scope`)}>{scopeControl}</div>
        <div className="flex shrink-0 items-center" ref={(element) => element?.querySelector("button")?.setAttribute("data-testid", `${id}-options`)}>{trailingControls}</div>
      </div>
    </div>
  );
}

export function UseWorkingHeaderControlsFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {useWorkingHeaderControlsStates.map((state) => (
            <HeaderFrame key={state.id} state={state} />
          ))}
          <PortalsInFixture />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
