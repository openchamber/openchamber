import { host, platform, Text, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { RelatedTrackerItem, TrackerItemMeta } from "../../src/ui/tracker-item-meta";
import { relatedTrackerItemStates, trackerItemMetaColumns } from "../../src/ui/tracker-item-meta.states";
import { probe } from "../probe";

export function TrackerItemMetaFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  const only = host.params.state;
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      <View class="flex-row items-start gap-3">
        {trackerItemMetaColumns.map((column, index) => (
          <View class="items-start gap-3">
            {column.filter(({ id }) => !only || id === only).map(({ id, width, direction, openable, ...props }) => (
              <View testID={`${id}-frame`} style={{ width, direction }}>
                <TrackerItemMeta
                  {...props}
                  testID={id}
                  onOpenIssue={openable ? (item) => probe(`${id}:open:${JSON.stringify(item)}`)() : undefined}
                />
              </View>
            ))}
            {index === 1 && !only ? relatedTrackerItemStates.map(({ id, width, direction, openable, ...props }) => (
              <View testID={`${id}-frame`} style={{ width, direction }}>
                <RelatedTrackerItem
                  {...props}
                  testID={id}
                  onOpen={openable ? (item) => probe(`${id}:open:${JSON.stringify(item)}`)() : undefined}
                />
              </View>
            )) : null}
          </View>
        ))}
      </View>
      {!only ? (
        <View
          testID={locale() === "uk" ? "tracker-item-meta-ukrainian" : "tracker-item-meta-show-ukrainian"}
          role="button"
          onPress={() => void showLocale("uk")}
          class="w-28 items-start text-[12.5px] leading-[18px] focus-visible:bg-interactive-hover"
        >
          <Text>{t("common.language.ukrainian")}</Text>
        </View>
      ) : null}
    </View>
  );
}
