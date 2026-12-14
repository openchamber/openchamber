import { host, platform, View } from "nsh";

import { FileContentMatchSummary } from "../../src/ui/file-content-match-summary";
import { fileContentMatchSummaryStates } from "../../src/ui/file-content-match-summary.states";
import { probe } from "../probe";

export function FileContentMatchSummaryFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {fileContentMatchSummaryStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <FileContentMatchSummary testID={id} {...props} />
        </View>
      ))}
    </View>
  );
}
