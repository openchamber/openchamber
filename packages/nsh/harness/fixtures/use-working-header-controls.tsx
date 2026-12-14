import { host, platform, View } from "nsh";

import { useWorkingHeaderControls } from "../../src/ui/use-working-header-controls";
import { useWorkingHeaderControlsStates } from "../../src/ui/use-working-header-controls.states";
import type { UseWorkingHeaderControlsState } from "../../src/ui/use-working-header-controls.states";
import { probe } from "../probe";

function HeaderFrame(props: { state: UseWorkingHeaderControlsState }) {
  const { id, width, direction, ...state } = props.state;
  const { scopeControl, trailingControls } = useWorkingHeaderControls({
    ...state,
    onScopeChange: (scope) => probe(`${id}:scope:${scope}`)(),
    onChangeUnreviewedOnly: (enabled) => probe(`${id}:unreviewedOnly:${String(enabled)}`)(),
    onChangeShowAllRepositories: (enabled) => probe(`${id}:showAllRepositories:${String(enabled)}`)(),
    onToggleWrapLines: probe(`${id}:wrapLines`),
    onToggleHideWhitespace: probe(`${id}:hideWhitespace`),
    onLayoutChange: (mode) => probe(`${id}:layout:${mode}`)(),
    onToggleExpandCollapseAll: probe(`${id}:expandCollapseAll`),
    testID: id,
  });
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <View testID={id} class="h-9 w-full min-w-0 flex-row items-center justify-between gap-2 px-2">
        <View class="min-w-0 flex-row items-center">{scopeControl}</View>
        <View class="shrink-0 flex-row items-center">{trailingControls}</View>
      </View>
    </View>
  );
}

export function UseWorkingHeaderControlsFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {useWorkingHeaderControlsStates.map((state) => (
        <HeaderFrame state={state} />
      ))}
    </View>
  );
}
