import { host, signal, View } from "nsh";

import { GuestAttachDialog } from "../../src/ui/guest-attach-dialog";
import { GUEST_ATTACH_DIALOG_STATE_PARAM, guestAttachDialogStates } from "../../src/ui/guest-attach-dialog.states";
import { probe } from "../probe";

export function GuestAttachDialogFixture() {
  const state = guestAttachDialogStates.find((candidate) => candidate.id === host.params[GUEST_ATTACH_DIALOG_STATE_PARAM]) ?? guestAttachDialogStates[0];
  const guestId = signal<string | null>(state?.guestId ?? null);
  if (!state) return null;
  return (
    <View testID="fixture" class="self-stretch w-[1280px] h-[800px] bg-background text-foreground antialiased" style={{ direction: state.direction }}>
      <GuestAttachDialog
        testID={state.id}
        guestId={guestId()}
        onOpenChange={(open) => {
          probe(`open-change:${String(open)}`)();
          if (!open) guestId.set(null);
        }}
      />
    </View>
  );
}
