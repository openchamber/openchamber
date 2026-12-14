import { host, platform, signal, View } from "nsh";

import { StreamingPlainTextOutput } from "../../src/ui/streaming-plain-text-output";
import { streamingPlainTextOutputStates } from "../../src/ui/streaming-plain-text-output.states";
import { probe } from "../probe";

export function StreamingPlainTextOutputFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  if (host.params.live === "true") return <LiveOutput />;

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-muted-foreground">
      {streamingPlainTextOutputStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <StreamingPlainTextOutput testID={id} {...props} />
        </View>
      ))}
    </View>
  );
}

function LiveOutput() {
  const output = signal("");
  host.on<string>("streaming-plain-text-output:update", (next) => output.set(next));

  return (
    <View class="w-80 text-muted-foreground">
      <StreamingPlainTextOutput testID="streaming-plain-text-output-live" output={output()} />
    </View>
  );
}
