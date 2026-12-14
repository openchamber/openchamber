import { host, platform, signal, Text, View } from "nsh";

import { GuestPopoverSheet } from "../../src/ui/guest-popover-sheet";
import { guestPopoverSheetState } from "../../src/ui/guest-popover-sheet.states";
import { probe } from "../probe";

export function GuestPopoverSheetFixture() {
  const state = guestPopoverSheetState(String(host.params.state ?? host.params.unit ?? ""));
  const open = signal(state.open);
  const blocked = signal(state.owner === "blocked");
  const ownerFrame = state.owner === "missing" ? null : { get blocked() { return blocked(); } };
  const close = probe("close");
  const openSheet = probe("open");
  const openHostDialog = probe("host-dialog");
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();

  return (
    <View testID="fixture" class="h-full w-full bg-background text-foreground antialiased" style={{ direction: state.direction }}>
      <View testID={`${state.id}-frame`} class="h-full w-full">
        {open() ? (
          <GuestPopoverSheet
            height={state.height}
            label={state.label}
            ownerFrame={ownerFrame}
            testID={state.id}
            onClose={() => {
              close();
              open.set(false);
            }}
          >
            <Text class="text-[16px] leading-[24px]">{state.content}</Text>
            {state.hostAction ? (
              <View
                testID="guest-popover-sheet-host-action"
                role="button"
                accessibilityLabel="Open host dialog"
                class="h-8 self-start items-center justify-center px-2"
                onPress={() => {
                  openHostDialog();
                  blocked.set(true);
                }}
              >
                <Text class="text-[16px] leading-[24px]">Open host dialog</Text>
              </View>
            ) : null}
            {state.hostAction ? (
              <View
                testID="guest-popover-sheet-guest-action"
                role="button"
                accessibilityLabel="Keep preview open"
                class="h-8 self-start items-center justify-center px-2"
                onPress={probe("guest-action")}
              >
                <Text class="text-[16px] leading-[24px]">Keep preview open</Text>
              </View>
            ) : null}
          </GuestPopoverSheet>
        ) : (
          <View
            testID="guest-popover-sheet-open"
            role="button"
            accessibilityLabel="Open preview"
            class="h-8 self-start items-center justify-center px-2"
            onPress={() => {
              openSheet();
              blocked.set(false);
              open.set(true);
            }}
          >
            <Text class="text-[16px] leading-[24px]">Open preview</Text>
          </View>
        )}
      </View>
    </View>
  );
}
