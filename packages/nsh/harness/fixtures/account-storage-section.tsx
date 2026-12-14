import { signal, View } from "nsh";

import { AccountStorageSection } from "../../src/ui/account-storage-section";
import { accountStorageSectionStates, fixtureKit, waitingSetupID } from "../../src/ui/account-storage-section.states";
import type { AccountStorageSectionState } from "../../src/ui/account-storage-section.states";
import type { AccountKeys, AccountStorageBackend } from "@/lib/account/storage";
import { probe } from "../probe";

function StorageState(props: { state: AccountStorageSectionState }) {
  const state = props.state;
  const accounts = signal(state.keys ? [state.keys] : []);
  const kit = signal(state.keys?.draft ? fixtureKit : null);
  const changeKeys = (patch: Partial<AccountKeys>) => {
    const next = accounts().map((keys) => ({ ...keys, ...patch }));
    accounts.set(next);
    return { accounts: next };
  };
  const unused = async (): Promise<never> => { throw new Error("Unexpected fixture request"); };
  const backend: AccountStorageBackend = {
    kind: "server",
    subscribe: () => () => {},
    keys: async () => ({ accounts: accounts() }),
    refreshKeys: async () => ({ accounts: accounts() }),
    syncStatus: async () => state.sync,
    beginSetup: async (accountId) => {
      probe(`${state.id}:setup:${accountId}`)();
      if (state.id === waitingSetupID) return new Promise<{ kit: string }>(() => {});
      changeKeys({ draft: "setup" });
      return { kit: fixtureKit };
    },
    beginNewKit: async () => {
      changeKeys({ draft: "new-kit" });
      return { kit: fixtureKit };
    },
    draft: unused,
    discardDraft: async () => changeKeys({ draft: null }),
    confirmDraft: async () => changeKeys({ draft: null, keys: "ready" }),
    startEnrolment: unused,
    confirmMatchSeen: unused,
    openInvitation: unused,
    closeInvitation: unused,
    startMatch: unused,
    confirmMatch: unused,
    cancelEnrolment: unused,
    approve: unused,
    checkCode: unused,
    deny: unused,
    restore: unused,
    rejoin: async (accountId) => {
      probe(`${state.id}:rejoin:${accountId}`)();
      return changeKeys({ keys: "needs-enrolment" });
    },
    setKind: unused,
    chooseFirstSync: unused,
    confirmDeletes: unused,
    exportArchive: unused,
    syncNow: unused,
    setRetired: unused,
    planConflict: unused,
    resolvePlan: unused,
  };
  const storage = {
    backend,
    get keys() { return accounts(); },
    sync: state.sync,
    loadFailed: state.loadFailed,
    reload: async () => {},
    apply: accounts.set,
  };

  return (
    <View testID={state.id} style={{ width: state.width, direction: state.direction }}>
      <AccountStorageSection
        testID={state.id}
        accounts={state.accounts}
        storage={storage}
        storageDraft={[kit(), kit.set]}
        onSignOut={async (accountId) => { probe(`${state.id}:sign-out:${accountId}`)(); }}
      />
    </View>
  );
}

export function AccountStorageSectionFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {accountStorageSectionStates.map((state) => <StorageState state={state} />)}
    </View>
  );
}
