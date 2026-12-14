import { host, platform, View } from "nsh";

import { PublishDialog } from "../../src/ui/publish-dialog";
import { publishDialogState } from "../../src/ui/publish-dialog.states";
import { probe } from "../probe";

export function PublishDialogFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = publishDialogState(String(host.params.state ?? host.params.unit ?? ""));
  return (
    <View
      testID="fixture"
      class="self-start bg-background text-foreground"
      style={{ width: state.frame.width, height: state.frame.height, direction: state.direction }}
    >
      <PublishDialog
        testID={state.id}
        context={state.context}
        onSelect={(targets) => probe(`${state.id}:onSelect:${JSON.stringify(targets)}`)()}
      />
    </View>
  );
}
