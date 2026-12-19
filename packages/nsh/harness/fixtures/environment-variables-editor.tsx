import { host, platform, signal, View } from "nsh";

import { EnvironmentVariablesEditor } from "../../src/ui/environment-variables-editor";
import { environmentVariablesEditorStates } from "../../src/ui/environment-variables-editor.states";
import { probe } from "../probe";

export function EnvironmentVariablesEditorFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const outcome = host.params.outcome === "fail" ? false : true;
  const pending = host.params.outcome === "pending";
  const added = signal<readonly string[]>([]);
  const answer = (statePending?: boolean) => (pending || statePending ? new Promise<boolean>(() => undefined) : Promise.resolve(outcome));
  return (
    <View testID="fixture" class="self-start items-start gap-6 bg-background p-4 text-foreground">
      {host.params.refresh === "true" ? <View testID="refresh" style={{ width: 8, height: 8 }} onPress={() => added.set(["AAA_NEW"])} /> : null}
      {environmentVariablesEditorStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <EnvironmentVariablesEditor
            testID={state.id}
            names={[...added(), ...state.names]}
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
