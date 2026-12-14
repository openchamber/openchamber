import { host, platform, signal, Storage, View } from "nsh";

import { ThemeStateAttributes } from "../../src/ui/theme-state-attributes";
import type { ThemeState } from "../../src/ui/theme-state-attributes";
import { themeStateAttributesStates, themeStateMatches } from "../../src/ui/theme-state-attributes.states";
import type { ThemeStateFixture } from "../../src/ui/theme-state-attributes.states";
import { probe } from "../probe";

function StateFrame({ state }: { state: ThemeStateFixture }) {
  const actual = signal<ThemeState>();
  const publish = (next: ThemeState | undefined) => actual.set(next);
  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
      <ThemeStateAttributes {...state.props} onThemeStateChange={publish} />
      <View testID={themeStateMatches(state, actual()) ? state.id : `${state.id}-unmatched`} class="h-3 w-3 bg-background" />
    </View>
  );
}

function ClockFixture() {
  return (
    <ThemeStateAttributes onThemeStateChange={(state) => {
      void Storage.setItem("theme-state-daypart", state?.daypart ?? "");
    }} />
  );
}

export function ThemeStateAttributesFixture() {
  if (host.params.clock === "true") return <ClockFixture />;
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {themeStateAttributesStates.map((state) => <StateFrame state={state} />)}
    </View>
  );
}
