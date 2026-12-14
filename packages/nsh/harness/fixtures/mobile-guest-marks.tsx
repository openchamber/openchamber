import { host, platform, signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { MobileGuestMarks } from "../../src/ui/mobile-guest-marks";
import { mobileGuestMarksStates } from "../../src/ui/mobile-guest-marks.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

export function MobileGuestMarksFixture() {
  const rowOpened = signal(false);
  const workspaceOpened = signal(false);
  const urlOpened = signal(false);
  const focusAfter = signal(false);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale("fr");
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <View testID="mobile-guest-marks-before" focusable class="size-3" />
      {mobileGuestMarksStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <View
            testID={state.id}
            class="flex-row items-center gap-1.5"
            focusable={false}
            onFocusIn={probe(`${state.id}:focus`)}
            onPress={probe(`${state.id}:parent-press`)}
          >
            <MobileGuestMarks
              testID={state.id}
              marks={state.marks}
              onOpenRow={() => {
                probe(`${state.id}:open-row`)();
                rowOpened.set(true);
              }}
              phonePanelGuestIds={state.phonePanelGuestIds && new Set(state.phonePanelGuestIds)}
              openGuestSurface={(options) => {
                probe(`${state.id}:surface:${JSON.stringify(options)}`)();
                if (state.workspaceAvailable) workspaceOpened.set(true);
                return { ok: state.workspaceAvailable === true };
              }}
              openExternalUrl={(url) => {
                probe(`${state.id}:url:${url}`)();
                urlOpened.set(true);
              }}
            />
          </View>
        </View>
      ))}
      <View
        testID="mobile-guest-marks-after"
        focusable
        class="size-3"
        onFocus={() => focusAfter.set(true)}
        onBlur={() => focusAfter.set(false)}
      />
      {focusAfter() ? <View testID="mobile-guest-marks-after-focused" class="absolute start-0 top-0 size-px" /> : null}
      {rowOpened() ? <View testID="mobile-guest-marks-row-opened" class="absolute start-0 top-0 size-px" /> : null}
      {workspaceOpened() ? <View testID="mobile-guest-marks-workspace-opened" class="absolute start-0 top-0 size-px" /> : null}
      {urlOpened() ? <View testID="mobile-guest-marks-url-opened" class="absolute start-0 top-0 size-px" /> : null}
      <Toaster position="top-center" layout="banner" offset={16} closeLabel={t("dialog.common.actions.close")} />
    </View>
  );
}
