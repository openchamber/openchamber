import { cleanup, host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { GuestToastActions } from "../../src/ui/guest-toast-actions";
import { guestToastActionsLocale, guestToastActionsStates } from "../../src/ui/guest-toast-actions.states";
import { probe } from "../probe";

function StateFrame({ state }: { state: (typeof guestToastActionsStates)[number] }) {
  const { id, width, direction, props, copyOutcome } = state;
  const dismissed = signal(false);
  const copied = probe(`${id}:copy`);
  const exact = probe(`${id}:exact-payload`);
  const dismiss = probe(`${id}:dismiss`);
  let attempts = 0;

  return (
    <View testID={`${id}-frame`} class="flex-row" style={{ width, direction }}>
      {!dismissed() && (
        <GuestToastActions
          testID={id}
          {...props}
          onCopy={(text) => {
            copied();
            if (text === props.copyText) exact();
            attempts += 1;
            if (copyOutcome === "pending") return new Promise<boolean>(() => {});
            if (copyOutcome === "rejected") return Promise.reject(new Error("Clipboard denied"));
            return Promise.resolve(copyOutcome !== "retry" || attempts > 1);
          }}
          onDismiss={() => {
            dismiss();
            dismissed.set(true);
          }}
        />
      )}
    </View>
  );
}

export function GuestToastActionsFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const ready = signal(false);
  void showLocale(guestToastActionsLocale).then((loaded) => ready.set(loaded));
  cleanup(host.on("guest-toast-actions:show-uk", () => { void showLocale("uk"); }));

  return () => ready() && (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {guestToastActionsStates.map((state) => <StateFrame state={state} />)}
    </View>
  );
}
