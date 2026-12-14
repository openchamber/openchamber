import { host, platform, View } from "nsh";

import { DiffPreview, WritePreview } from "../../src/ui/chat-diff-preview";
import { diffPreviewStates, writePreviewStates } from "../../src/ui/chat-diff-preview.states";
import { probe } from "../probe";

export function DiffPreviewFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const testStates = host.params.case === "highlighting";

  return (
    <View testID="fixture" class="self-start flex-row items-start gap-4 bg-background p-4 text-foreground antialiased">
      <View class="items-start gap-3">
        {diffPreviewStates.map(({ id, width, direction, props, highlighted }) => (
          <View testID={`${id}-frame`} style={{ width, direction }}>
            <DiffPreview {...props} testID={id} highlighted={highlighted} />
          </View>
        ))}
      </View>
      <View class="items-start gap-3">
        {writePreviewStates.filter((state) => Boolean(state.nativeOnly) === testStates).map(({ id, width, direction, props, highlighted }) => (
          <View testID={`${id}-frame`} style={{ width, direction }}>
            <WritePreview {...props} testID={id} highlighted={highlighted} />
          </View>
        ))}
      </View>
    </View>
  );
}
