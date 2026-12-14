import { View } from "nsh";

import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";

import { SourceControlAccountControl } from "../../src/ui/source-control-account-control";
import { sourceControlAccountControlStates } from "../../src/ui/source-control-account-control.states";
import { probe } from "../probe";

const github = { ...unknownProviderDescriptor("github"), label: "GitHub", icon: { sprite: "github", filledSprite: "github-fill" } };

export function SourceControlAccountControlFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {sourceControlAccountControlStates.map((state) => (
        <View testID={`${state.id}-frame`} class="items-start" style={{ width: state.width, direction: state.direction }}>
          <SourceControlAccountControl
            testID={state.id}
            identity={state.identity}
            status={state.status}
            descriptor={github}
            onSwitchAccount={(accountId) => {
              probe(`switch:${state.id}:${accountId}`)();
              return Promise.resolve();
            }}
          />
        </View>
      ))}
    </View>
  );
}
