import { host, signal, View } from "nsh";

import { ReadyStorage } from "../../src/ui/ready-storage";
import { readyStorageState } from "../../src/ui/ready-storage.states";
import { probe } from "../probe";

const noop = () => undefined;

export function ReadyStorageFixture() {
  const state = readyStorageState(String(host.params.state ?? ""));
  const invitation = signal(state.keys.invitation ?? null);
  return () => (
    <View testID="fixture" class="self-start bg-background p-4 text-foreground" style={{ direction: state.rtl ? "rtl" : "ltr" }}>
      <View style={{ width: state.width }}>
        <ReadyStorage testID={state.id} keys={{ ...state.keys, invitation: invitation() }} sync={state.sync} busy={state.busy} withSync={state.withSync}
          requestActions={{ onApprove: async () => null, onDeny: noop, onStartMatch: noop, onConfirmMatch: noop, onScan: null }}
          kindActions={{ onToggle: noop, onConfirmDeletes: noop, onRetire: noop, onResolve: noop }}
          onOpenInvitation={() => invitation.set({ link: "https://example.test/invite/fixture", expiresAt: Date.UTC(2099, 0, 1) })}
          onCloseInvitation={() => invitation.set(null)}
          onFirstSync={(choice: "account" | "local") => probe(`first:${choice}`)()} onSyncNow={probe("sync-now")} onNewKit={probe("new-kit")} />
      </View>
    </View>
  );
}
