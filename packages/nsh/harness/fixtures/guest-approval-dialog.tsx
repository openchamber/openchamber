import { host, platform, signal, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { GuestApprovalDialog } from "../../src/ui/guest-approval-dialog";
import { guestApprovalDialogState, guestApprovalDialogStates } from "../../src/ui/guest-approval-dialog.states";
import { probe } from "../probe";

export function GuestApprovalDialogFixture() {
  const state = guestApprovalDialogState(String(host.params.state ?? host.params.unit ?? ""));
  const guest = signal(state.closed ? null : state.guest);
  const close = (action: string) => {
    probe(`${state.id}:${action}`)();
    guest.set(null);
  };
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  if (locale() !== state.locale) void showLocale(state.locale);

  return (
    <View testID="fixture" class="flex-1 w-full bg-background text-foreground" style={{ direction: state.direction }}>
      <View testID={`${state.id}-frame`} class="bg-background flex-1 items-start p-4">
        {locale() === state.locale && guest() === null ? (
          <Button testID={`${state.id}-trigger`} label={t("settings.extensions.review")} size="sm" variant="outline"
            onPress={() => {
              probe(`${state.id}:open`)();
              guest.set(state.guest);
            }} />
        ) : null}
        {locale() === state.locale ? (
          <GuestApprovalDialog
            testID={state.id}
            guest={guest()}
            busy={state.busy ?? false}
            sheet={state.phone}
            guestPanelOpensHere={state.phone ? Boolean(state.guest.entry && state.guest.entryMobile) : undefined}
            onApprove={(approved) => close(`approve:${approved.id}`)}
            onDecline={(declined) => close(`decline:${declined.id}`)}
            onLater={state.later ? () => close("later") : undefined}
            onDismiss={() => close("dismiss")}
          />
        ) : null}
      </View>
    </View>
  );
}

export const guestApprovalDialogFixtures = guestApprovalDialogStates.map(({ id }) => [id, GuestApprovalDialogFixture] as const);
