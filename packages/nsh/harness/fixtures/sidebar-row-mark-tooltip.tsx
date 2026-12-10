import { cleanup, host, Image, keymap, platform, Scroll, signal, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { SidebarRowMarkTooltip } from "../../src/ui/sidebar-row-mark-tooltip";
import { sidebarRowMarkTooltipFixture as fixture } from "../../src/ui/sidebar-row-mark-tooltip.states";
import { probe } from "../probe";

const SHIELD = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M3.78307 2.82598L12 1L20.2169 2.82598C20.6745 2.92766 21 3.33347 21 3.80217V13.7889C21 15.795 19.9974 17.6684 18.3282 18.7812L12 23L5.6718 18.7812C4.00261 17.6684 3 15.795 3 13.7889V3.80217C3 3.33347 3.32553 2.92766 3.78307 2.82598ZM5 4.60434V13.7889C5 15.1263 5.6684 16.3752 6.7812 17.1171L12 20.5963L17.2188 17.1171C18.3316 16.3752 19 15.1263 19 13.7889V4.60434L12 3.04879L5 4.60434Z"/></svg>',
)}`;

function FixtureRow() {
  const changedLabel = signal(false);
  const changeLabel = () => changedLabel.set(true);
  const macos = platform.os === "macos";
  let unbindLabelKey: (() => void) | undefined;
  const releaseLabelKey = () => {
    unbindLabelKey?.();
    unbindLabelKey = undefined;
  };
  cleanup(releaseLabelKey);

  return (
    <View
      testID="fixture"
      class="self-start flex-row items-center bg-background text-foreground antialiased"
      style={{ gap: fixture.gap, paddingVertical: fixture.paddingBlock, paddingHorizontal: fixture.paddingInline }}
    >
      <SidebarRowMarkTooltip
        testID={fixture.popupId}
        label={t(changedLabel() ? fixture.changedLabelKey : fixture.labelKey)}
        onPress={probe("row-mark-press")}
        renderTrigger={(bindings) => (
          <View
            {...bindings}
            testID={fixture.triggerId}
            role="button"
            focusable
            accessibilityLabel={t(fixture.labelKey)}
            hitSlop={4}
            class="size-3 shrink-0 rounded-[4px] text-status-warning focus-visible:bg-interactive-hover focus-visible:ring-2 focus-visible:ring-ring"
            onFocus={macos ? () => {
              bindings.onFocus?.();
              releaseLabelKey();
              unbindLabelKey = keymap.bind(fixture.changeLabelKey.toLowerCase(), changeLabel, { forFocus: true });
            } : bindings.onFocus}
            onBlur={macos ? () => {
              releaseLabelKey();
              bindings.onBlur?.();
            } : bindings.onBlur}
            onKeyDown={macos ? undefined : ({ key }) => {
              if (key === fixture.changeLabelKey) changeLabel();
            }}
          >
            <Image testID={fixture.iconId} src={SHIELD} class="size-3 tint-current" accessibilityElementsHidden />
          </View>
        )}
      />
      <Button
        testID={fixture.nextFocusId}
        variant="ghost"
        size="xs"
        class="focus-visible:bg-interactive-hover"
        label={t("gitView.common.done")}
        onPress={probe("next-focus-press")}
      />
    </View>
  );
}

export function SidebarRowMarkTooltipFixture() {
  if (host.params.scroll !== "true") return <FixtureRow />;

  return (
    <Scroll testID="sidebar-row-mark-scroll" class="h-[168px] w-[480px]" scrollbar={false}>
      <FixtureRow />
      <View class="h-24" />
    </Scroll>
  );
}
