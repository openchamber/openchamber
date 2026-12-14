import { host, platform, signal, Text, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { ContextPanelRevealMenuItem } from "../../src/ui/context-panel-reveal-menu-item";
import { contextPanelRevealMenuItemStates, revealMenuFixture, revealPlatforms } from "../../src/ui/context-panel-reveal-menu-item.states";
import type { ContextPanelRevealMenuItemState } from "../../src/ui/context-panel-reveal-menu-item.states";
import { DropdownMenu } from "../../src/ui/dropdown-menu/dropdown-menu";
import { MenuDisabledReason } from "../../src/ui/dropdown-menu/menu-availability";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

type RevealPlatform = typeof revealPlatforms[number];

function RevealRow(row: { state: ContextPanelRevealMenuItemState; platform: RevealPlatform }) {
  const { state } = row;
  const { id, width, direction, availability, props } = state;
  const revealPath = async (path: string) => {
    probe(`reveal:${id}:${path}`)();
    if (availability === "rejects") throw new Error("reveal rejected");
    return { success: availability !== "unsuccessful" };
  };
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <MenuDisabledReason.Provider value={() => availability === "disabled" ? t("common.unavailable") : null}>
        <ContextPanelRevealMenuItem
          {...props}
          testID={id}
          revealPath={availability === "missing" ? undefined : revealPath}
          isBrowserClient={availability === "browser"}
          foreignDisk={availability === "foreign" || availability === "space"}
          revealLabelKey={row.platform.key}
        />
      </MenuDisabledReason.Provider>
    </View>
  );
}

export function ContextPanelRevealMenuItemFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(revealMenuFixture.locale);
  const selected = signal<RevealPlatform>(revealPlatforms[0]);
  return (
    <View
      testID="fixture"
      class="self-start items-start bg-background p-4 text-foreground antialiased"
      style={{ width: revealMenuFixture.width, height: revealMenuFixture.height }}
    >
      {locale() === revealMenuFixture.locale ? (
        <>
          <DropdownMenu
            defaultOpen
            trigger={
              <View
                testID={revealMenuFixture.trigger}
                role="button"
                accessibilityLabel={t("diffView.actions.moreActions")}
                class="h-7 w-40 items-start justify-center text-[13.5px] leading-[20px]"
              >
                <Text>{t("diffView.actions.moreActions")}</Text>
              </View>
            }
          >
            {contextPanelRevealMenuItemStates.map((state) => <RevealRow state={state} platform={selected()} />)}
          </DropdownMenu>
          <View class="absolute end-4 top-4 flex-row gap-1">
            {revealPlatforms.slice(1).map((choice) => <Button testID={`reveal-platform-${choice.id}`} variant="outline" size="sm" label={choice.id} onPress={() => selected.set(choice)} />)}
          </View>
          <Toaster
            position="top-left"
            closeLabel={t("dialog.common.actions.close")}
            testIDs={{ "toast-1": revealMenuFixture.error }}
          />
        </>
      ) : null}
    </View>
  );
}
