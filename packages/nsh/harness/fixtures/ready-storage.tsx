import { host, signal, View } from "nsh";

import { ReadyStorage } from "../../src/ui/ready-storage";
import { readyStorageState } from "../../src/ui/ready-storage.states";
import { probe } from "../probe";

const noop = () => undefined;

export function ReadyStorageFixture() {
  const state = readyStorageState(String(host.params.state ?? ""));
  const invitation = signal(state.keys.invitation ?? null);
  const keys = signal(state.keys);
  const sync = signal(state.sync);
  const busy = signal(state.busy);
  const refresh = () => {
    keys.set({ ...keys(), pendingEnrolments: keys().pendingEnrolments.map((request) => ({ ...request })) });
    const current = sync();
    sync.set(current && { ...current });
  };
  const approve = async () => {
    busy.set(true);
    await Promise.resolve();
    refresh();
    busy.set(false);
    return "The code does not match.";
  };
  return () => (
    <View testID="fixture" class="self-start bg-background p-4 text-foreground" style={{ direction: state.rtl ? "rtl" : "ltr" }}>
      <View style={{ width: state.width }}>
        <ReadyStorage testID={state.id} keys={{ ...keys(), invitation: invitation() }} sync={sync()} busy={busy()} withSync={state.withSync}
          requestActions={{ onApprove: approve, onDeny: noop, onStartMatch: noop, onConfirmMatch: noop, onScan: null }}
          kindActions={{ onToggle: noop, onConfirmDeletes: noop, onRetire: noop, onResolve: noop }}
          onOpenInvitation={() => invitation.set({ link: "https://example.test/invite/fixture", expiresAt: Date.UTC(2099, 0, 1) })}
          onCloseInvitation={() => invitation.set(null)}
          onFirstSync={(choice: "account" | "local") => probe(`first:${choice}`)()} onSyncNow={() => { probe("sync-now")(); refresh(); }} onNewKit={probe("new-kit")} />
      </View>
    </View>
  );
}
