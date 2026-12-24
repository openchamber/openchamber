import { cleanup, host, platform, signal, View } from "nsh";

import type { AccountKeys } from "@/lib/account/storage";

import { AccountKeysPanel } from "../../src/ui/account-keys-panel";
import type { AccountStorageView } from "../../src/ui/account-keys-panel";
import { ACCOUNT_KEYS_FIXTURE_KIT, accountKeysPanelEmail, accountKeysPanelStates } from "../../src/ui/account-keys-panel.states";
import type { AccountKeysPanelState } from "../../src/ui/account-keys-panel.states";
import { probe } from "../probe";

const allKeys = (): AccountKeys[] => accountKeysPanelStates.flatMap((state) => (state.keys ? [state.keys] : []));

function PanelFrame(props: { state: AccountKeysPanelState }) {
  const { id, width, direction, accountId, kit } = props.state;
  const failed = host.params.case === "load-failed";
  const keys = signal<AccountKeys[] | null>(failed ? null : allKeys());
  const currentKit = signal(kit ?? null);
  if (host.params.refresh) {
    const timer = setInterval(() => {
      keys.update((entries) => entries?.map((entry) => ({ ...entry, enrolment: entry.enrolment && { ...entry.enrolment } })) ?? null);
      probe(`${id}:refreshed`)();
    }, 50);
    cleanup(() => clearInterval(timer));
  }
  let setupStarted = false;
  const storage = (): AccountStorageView => ({
    backend: {
      beginSetup: async (idToSetUp) => {
        probe(`${id}:beginSetup:${idToSetUp}`)();
        setupStarted = true;
        return { kit: ACCOUNT_KEYS_FIXTURE_KIT };
      },
      startEnrolment: async () => {
        probe(`${id}:startEnrolment`)();
        return { code: "000000", expiresAt: 0 };
      },
      confirmDraft: async () => {
        probe(`${id}:confirmDraft`)();
        return { accounts: keys() ?? [] };
      },
      confirmMatchSeen: async () => {
        probe(`${id}:confirmMatchSeen`)();
        return { accounts: keys() ?? [] };
      },
      cancelEnrolment: async () => {
        probe(`${id}:cancelEnrolment`)();
        return { accounts: keys() ?? [] };
      },
      restore: async () => {
        probe(`${id}:restore`)();
        return { accounts: keys() ?? [] };
      },
    },
    keys: keys(),
    loadFailed: failed,
    reload: async () => {
      probe(`${id}:reload`)();
      if (setupStarted) keys.update((entries) => (entries ?? []).map((entry) =>
        entry.accountId === accountId ? { ...entry, draft: "setup" } : entry));
    },
    apply: (next) => keys.set(next),
  });
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <AccountKeysPanel
        testID={id}
        prompt={{ accountId, need: "setup", finish: (ready) => probe(`${id}:finish:${String(ready)}`)() }}
        storage={storage()}
        email={accountKeysPanelEmail(accountId)}
        kit={currentKit()}
        onKitChange={currentKit.set}
        cancelAccountKeysPrompt={probe(`${id}:cancelPrompt`)}
      />
    </View>
  );
}

export function AccountKeysPanelFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const selected = host.params.case;
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {accountKeysPanelStates.filter(({ id }) => !selected || selected === "load-failed" || selected === id).map((state) => (
        <PanelFrame state={state} />
      ))}
    </View>
  );
}
