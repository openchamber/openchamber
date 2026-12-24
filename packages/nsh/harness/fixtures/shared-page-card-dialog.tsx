import { host, platform, signal, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { SharedPageCardDialog } from "../../src/ui/shared-page-card-dialog";
import type { SharedPageCardDialogProps } from "../../src/ui/shared-page-card-dialog";
import { sharedPageCardDialogReference, sharedPageCardDialogState } from "../../src/ui/shared-page-card-dialog.states";
import { probe } from "../probe";

export function SharedPageCardDialogFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = sharedPageCardDialogState(String(host.params.state ?? host.params.unit ?? ""));
  const { id, width, height, direction } = state;
  const reference = signal<SharedPageCardDialogProps["reference"]>(state.props.reference);
  const triggerFocused = signal(false);
  const open = probe(`${id}:open`);
  const close = probe(`${id}:close`);
  void showLocale(state.locale);

  return (
    <View testID="fixture" class="self-start bg-background text-foreground antialiased" style={{ width, height, direction }}>
      <View
        class="items-start p-4"
        accessibilityElementsHidden={reference() !== null}
        onFocusIn={() => triggerFocused.set(true)}
        onFocusOut={() => triggerFocused.set(false)}
      >
        <Button
          testID={`${id}-open`}
          variant="ghost"
          size="sm"
          label={t("chat.sharedPage.card.open")}
          onPress={() => {
            open();
            reference.set(state.props.reference ?? sharedPageCardDialogReference);
          }}
        />
      </View>
      {triggerFocused() && reference() === null ? (
        <View testID={`${id}-trigger-focused`} class="absolute start-0 top-0 size-px pointer-events-none" />
      ) : null}
      {locale() === state.locale ? (
        <SharedPageCardDialog
          testID={id}
          reference={reference()}
          bottomSheet={state.props.bottomSheet}
          chipProps={{ received: { page: null, turnedOff: false, checked: false, relayError: null, text: null, registerError: reference()?.receivedId ? null : t("chat.sharedPage.chip.failed") } }}
          onChange={(next) => {
            probe(`${id}:change:${JSON.stringify(next)}`)();
            reference.set(next);
          }}
          onClose={() => {
            close();
            reference.set(null);
          }}
        />
      ) : null}
    </View>
  );
}
