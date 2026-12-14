import { host, platform, signal, View } from "nsh";

import { direction, locale, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { FOCUS_FILL } from "../../src/ui/focus";
import { NewPinListDialog } from "../../src/ui/new-pin-list-dialog";
import type { NewPinListDialogProps } from "../../src/ui/new-pin-list-dialog";
import { newPinListDialogState } from "../../src/ui/new-pin-list-dialog.states";
import { probe } from "../probe";

export function NewPinListDialogFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = newPinListDialogState(String(host.params.state ?? host.params.unit ?? ""));
  const request = () => ({ pin: (id: string) => probe(`pin:${id}`)() });
  const current = signal<NewPinListDialogProps["pinListRequest"]>(state.closed ? null : request());
  const lang = state.locale ?? "en";
  if (lang !== locale()) void showLocale(lang);

  return (
    <View testID="fixture" class="flex-1 w-full bg-background" style={{ direction: direction() }}>
      <View class="p-4 items-start" accessibilityElementsHidden={current() != null}>
        <Button
          testID={current() == null ? `${state.id}-open` : undefined}
          variant="outline"
          class={FOCUS_FILL}
          label={t("sessions.sidebar.pinTo.newList")}
          onPress={() => {
            probe("open")();
            current.set(request());
          }}
        />
      </View>
      {locale() === lang ? (
        <NewPinListDialog
          testID={state.id}
          pinListRequest={current()}
          closePinListRequest={() => {
            probe("close")();
            current.set(null);
          }}
          createPinListWithSection={(name) => {
            probe(`create:${name}`)();
            return state.atCapacity ? null : { id: "created-list", name };
          }}
          sheet={state.sheet}
        />
      ) : null}
    </View>
  );
}
