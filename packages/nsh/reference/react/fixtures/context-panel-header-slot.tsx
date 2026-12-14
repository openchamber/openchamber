import { useState } from "react";

import { ContextPanelHeaderSlotProvider, ContextPanelHeaderToolbar } from "@/components/layout/contextPanelHeaderSlot";
import { useInContextPanelHeader } from "@/components/layout/contextPanelHeaderSlotContext";

import { contextPanelHeaderSlotStates, headerSlotControls } from "../../../src/ui/context-panel-header-slot.states";
import type { ContextPanelHeaderSlotState } from "../../../src/ui/context-panel-header-slot.states";

function FixtureButton(props: { id: string; label: string; disabled?: boolean; onClick?: () => void }) {
  return (
    <button data-testid={props.id} type="button" className="flex h-6 shrink-0 items-center px-2 bg-muted disabled:opacity-50"
      disabled={props.disabled} onClick={props.onClick}>
      {props.label}
    </button>
  );
}

function ToolbarContent({ state: { id, label, controls } }: { state: ContextPanelHeaderSlotState }) {
  const suffix = useInContextPanelHeader() ? "header" : "inline";
  return (
    <div data-testid={`${id}-content`} className="flex items-center min-w-0 shrink gap-1 ps-2">
      <span data-testid={`${id}-label`} className="min-w-0 shrink truncate">{label}</span>
      {controls && <>
        <FixtureButton id={`${id}-action-${suffix}`} label={headerSlotControls.action} />
        <FixtureButton id={`${id}-disabled-${suffix}`} label={headerSlotControls.disabled} disabled />
      </>}
    </div>
  );
}

function SlotCase({ state }: { state: ContextPanelHeaderSlotState }) {
  const { id, width, direction, placement, controls, empty, secondLabel } = state;
  const [header, setHeader] = useState<HTMLDivElement | null>(null);
  const [slotted, setSlotted] = useState(placement === "slotted" || placement === "masked");
  const toolbar = <ContextPanelHeaderToolbar>{empty ? null : <ToolbarContent state={state} />}</ContextPanelHeaderToolbar>;

  return (
    <div data-testid={`${id}-frame`} dir={direction} style={{ width }}>
      {controls && <div className="flex"><FixtureButton id={`${id}-toggle`} label={headerSlotControls.toggle} onClick={() => setSlotted(!slotted)} /></div>}
      <div ref={setHeader} data-testid={`${id}-header`} className="flex h-8 min-w-0 items-stretch bg-muted/30" />
      <div data-testid={`${id}-body`} className="flex h-8 min-w-0 items-stretch">
        {placement === "default" ? toolbar : (
          <ContextPanelHeaderSlotProvider value={slotted ? header : null}>
            {placement === "masked" ? (
              <ContextPanelHeaderSlotProvider value={null}>{toolbar}</ContextPanelHeaderSlotProvider>
            ) : toolbar}
            {secondLabel && (
              <ContextPanelHeaderToolbar>
                <span data-testid={`${id}-second`} className="self-center">{secondLabel}</span>
              </ContextPanelHeaderToolbar>
            )}
          </ContextPanelHeaderSlotProvider>
        )}
      </div>
    </div>
  );
}

export function ContextPanelHeaderSlotProviderFixture() {
  return (
    <div className="flex w-max flex-col items-start gap-3 bg-background p-4 text-foreground text-[14px] leading-[20px] antialiased">
      {contextPanelHeaderSlotStates.map((state) => <SlotCase key={state.id} state={state} />)}
    </div>
  );
}
