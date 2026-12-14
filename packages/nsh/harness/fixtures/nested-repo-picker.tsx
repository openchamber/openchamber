import { host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { NestedRepoPicker } from "../../src/ui/nested-repo-picker";
import { nestedRepoPickerStates } from "../../src/ui/nested-repo-picker.states";
import type { NestedRepoPickerState } from "../../src/ui/nested-repo-picker.states";
import { probe } from "../probe";

function PickerFrame({ state }: { state: NestedRepoPickerState }) {
  const { id, width, direction, props, initiallyOpen } = state;
  const selected = signal(props.selectedRepository);
  return (
    <View testID={`${id}-frame`} class="items-start" style={{ width, direction }}>
      <NestedRepoPicker
        {...props}
        testID={id}
        defaultOpen={initiallyOpen}
        selectedRepository={selected()}
        onSelectRepository={(repository) => {
          probe(`${id}:select`)();
          selected.set(repository);
        }}
      />
    </View>
  );
}

export function NestedRepoPickerFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const ready = signal(false);
  void showLocale("ar").then(() => ready.set(true));
  return (
    <View testID={ready() ? "fixture" : undefined} class="self-start items-start gap-3 bg-background px-4 pt-4 pb-28 text-foreground">
      {ready() ? nestedRepoPickerStates.map((state) => <PickerFrame state={state} />) : null}
    </View>
  );
}
