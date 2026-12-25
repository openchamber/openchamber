import { signal, Text, View } from "nsh";

import { ContextPanelHeaderSlotProvider, ContextPanelHeaderToolbar, createContextPanelHeaderSlot, useInContextPanelHeader } from "../../src/ui/context-panel-header-slot";
import { contextPanelHeaderSlotStates, headerSlotControls } from "../../src/ui/context-panel-header-slot.states";
import type { ContextPanelHeaderSlotState } from "../../src/ui/context-panel-header-slot.states";
import { probe } from "../probe";

function FixtureButton(props: { id: string; label: string; disabled?: boolean; onPress: () => void }) {
  return (
    <View testID={props.id} class="h-6 shrink-0 flex-row items-center px-2 bg-muted disabled:opacity-50"
      role="button" accessibilityLabel={props.label} accessibilityState={{ disabled: props.disabled }}
      disabled={props.disabled} focusable={!props.disabled} onPress={props.onPress}>
      <Text>{props.label}</Text>
    </View>
  );
}

function ToolbarContent(props: { state: ContextPanelHeaderSlotState }) {
  const { id, label, controls } = props.state;
  const suffix = useInContextPanelHeader()() ? "header" : "inline";
  return (
    <View testID={`${id}-content`} class="flex-row items-center min-w-0 shrink gap-1 ps-2">
      <Text testID={`${id}-label`} class="min-w-0 shrink truncate">{label}</Text>
      {controls && <>
        <FixtureButton id={`${id}-action-${suffix}`} label={headerSlotControls.action} onPress={probe(`${id}-action`)} />
        <FixtureButton id={`${id}-disabled-${suffix}`} label={headerSlotControls.disabled} onPress={probe(`${id}-disabled`)} disabled />
      </>}
    </View>
  );
}

function SlotCase(props: { state: ContextPanelHeaderSlotState }) {
  const { id, width, direction, placement, controls, empty, secondLabel } = props.state;
  const header = createContextPanelHeaderSlot();
  const slotted = signal(placement === "slotted" || placement === "masked");
  const toggle = () => {
    probe(`${id}-toggle`)();
    slotted.set(!slotted());
  };
  const toolbar = () => (
    <ContextPanelHeaderToolbar>{empty ? null : <ToolbarContent state={props.state} />}</ContextPanelHeaderToolbar>
  );

  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      {controls && <View class="flex-row"><FixtureButton id={`${id}-toggle`} label={headerSlotControls.toggle} onPress={toggle} /></View>}
      <View testID={`${id}-header`} class="h-8 flex-row min-w-0 items-stretch bg-muted/30">
        {header()}
      </View>
      <View testID={`${id}-body`} class="h-8 flex-row min-w-0 items-stretch">
        {placement === "default" ? toolbar() : (
          <ContextPanelHeaderSlotProvider value={slotted() ? header : null}>
            {placement === "masked" ? (
              <ContextPanelHeaderSlotProvider value={null}>{toolbar()}</ContextPanelHeaderSlotProvider>
            ) : toolbar()}
            {secondLabel && (
              <ContextPanelHeaderToolbar>
                <Text testID={`${id}-second`} class="self-center">{secondLabel}</Text>
              </ContextPanelHeaderToolbar>
            )}
          </ContextPanelHeaderSlotProvider>
        )}
      </View>
    </View>
  );
}

export function ContextPanelHeaderSlotProviderFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground text-[14px] leading-[20px] antialiased">
      {contextPanelHeaderSlotStates.map((state) => <SlotCase state={state} />)}
    </View>
  );
}
