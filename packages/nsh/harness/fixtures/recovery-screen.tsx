import { host, platform, View } from "nsh";

import { RecoveryScreen } from "../../src/ui/recovery-screen";
import { recoveryScreenState } from "../../src/ui/recovery-screen.states";
import { probe } from "../probe";

export function RecoveryScreenFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = recoveryScreenState(String(host.params.state ?? host.params.unit ?? ""));
  return (
    <View
      testID="fixture"
      class="self-start bg-background text-foreground"
      style={{ width: state.frame.width, height: state.frame.height, direction: state.direction }}
    >
      <RecoveryScreen
        testID={state.id}
        variant={state.variant}
        hostUrl={state.hostUrl}
        hostLabel={state.hostLabel}
        showRemoteForm={state.showRemoteForm}
        isRetrying={state.isRetrying}
        localAvailable={state.localAvailable}
        onRetry={probe(`${state.id}:onRetry`)}
        onChooseRemote={probe(`${state.id}:onChooseRemote`)}
        onCloseRemoteForm={probe(`${state.id}:onCloseRemoteForm`)}
        onEnterLocalSetup={probe(`${state.id}:onEnterLocalSetup`)}
        reloadConfig={() => {
          probe(`${state.id}:reloadConfig`)();
          return Promise.resolve();
        }}
        reloadWindow={probe(`${state.id}:reloadWindow`)}
      />
    </View>
  );
}
