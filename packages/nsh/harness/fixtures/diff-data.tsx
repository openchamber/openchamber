import { host, platform, Text, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { formatDiffTotals } from "../../src/ui/diff-data";
import { diffDataStates } from "../../src/ui/diff-data.states";
import { probe } from "../probe";

export function DiffDataFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {diffDataStates.map(({ id, width, direction, caption, args }) => (
        <View testID={`${id}-frame`} style={{ width, direction: direction ?? "ltr" }}>
          {caption ? (
            <Text testID={`${id}-caption`} class="text-start text-[12px] leading-[16px]">{t(caption)}</Text>
          ) : null}
          <View testID={id} class="flex-row items-center">
            {formatDiffTotals(...args)}
          </View>
        </View>
      ))}
    </View>
  );
}
