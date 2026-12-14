import { host, platform, Text, View } from "nsh";

import arabic from "../../src/lib/i18n/catalogs/ar.json";
import { template } from "../../src/lib/i18n";
import { formatTemplate } from "../../src/lib/i18n/format";
import { DraftProjectName } from "../../src/ui/draft-project-name";
import { draftProjectNameStates } from "../../src/ui/draft-project-name.states";
import { probe } from "../probe";

export function DraftProjectNameFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-5 bg-background p-4 text-foreground antialiased">
      {draftProjectNameStates.map(({ id, width, direction, props, heading }) => {
        const title = heading ? (direction === "rtl" ? formatTemplate(arabic[heading]) : template(heading)) : undefined;
        const [prefix, suffix] = title?.split("{project}") ?? [];
        const composerTitle = heading === "chat.emptyState.leadDraftTitleWithProject";
        return (
          <View testID={`${id}-frame`} style={{ width, direction }}>
            <View testID={id} class="min-h-9 flex-row items-start text-[30px] leading-[36px] tracking-tight" onFocusIn={probe(`${id}:focus`)}>
              {prefix ? <Text testID={`${id}-prefix`}>{prefix}</Text> : null}
              <DraftProjectName
                {...props}
                testID={`${id}-name`}
                trailingText={composerTitle ? undefined : suffix ?? props.trailingText}
              />
              {composerTitle ? <Text testID={`${id}-suffix`}>{suffix}</Text> : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}
