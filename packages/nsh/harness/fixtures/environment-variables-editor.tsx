import { host, platform, View } from "nsh";

import { EnvironmentVariablesEditor } from "../../src/ui/environment-variables-editor";
import { environmentVariablesEditorStates } from "../../src/ui/environment-variables-editor.states";
import { probe } from "../probe";

export function EnvironmentVariablesEditorFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const outcome = host.params.outcome === "fail" ? false : true;
  const pending = host.params.outcome === "pending";
  const answer = (statePending?: boolean) => (pending || statePending ? new Promise<boolean>(() => undefined) : Promise.resolve(outcome));
  return (
    <View testID="fixture" class="self-start items-start gap-6 bg-background p-4 text-foreground">
      {environmentVariablesEditorStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <EnvironmentVariablesEditor
            testID={state.id}
            names={state.names}
            disabled={state.disabled}
            onSet={(name, value) => {
              probe(`${state.id}:onSet:${name}=${value}`)();
              return answer(state.pending);
            }}
            onRemove={(name) => {
              probe(`${state.id}:onRemove:${name}`)();
              return answer(state.pending);
            }}
          />
        </View>
      ))}
    </View>
  );
}
