import { host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { InputEscapeAction } from "../../src/ui/input/input";
import { ProjectsFolderField } from "../../src/ui/projects-folder-field";
import { projectsFolderFieldStates, projectsFolderFixtureLocale } from "../../src/ui/projects-folder-field.states";
import type { ProjectsFolderFieldState } from "../../src/ui/projects-folder-field.states";
import { probe } from "../probe";

function FieldFrame({ id, width, direction, props }: ProjectsFolderFieldState) {
  const value = signal(props.value);
  let saved = props.value ?? "";

  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <InputEscapeAction.Provider value={probe(`${id}:closeSettings`)}>
        <ProjectsFolderField
          testID={id}
          value={value()}
          loadFailed={props.loadFailed}
          setValue={(next) => {
            value.set(next);
            probe(`${id}:edit`)();
          }}
          save={() => {
            probe(`${id}:blur`)();
            const next = value()?.trim();
            if (next === undefined || next === saved) return;
            probe(`${id}:save:${next}`)();
            saved = next;
          }}
        />
      </InputEscapeAction.Provider>
    </View>
  );
}

export function ProjectsFolderFieldFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  const ready = signal(false);
  void showLocale(projectsFolderFixtureLocale).then((loaded) => ready.set(loaded));

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {ready() ? projectsFolderFieldStates.map((state) => <FieldFrame {...state} />) : null}
    </View>
  );
}
