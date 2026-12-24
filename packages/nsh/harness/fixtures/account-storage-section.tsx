import { cleanup, host, signal, View } from "nsh";

import { AccountStorageSection } from "../../src/ui/account-storage-section";
import { accountStorageSectionStates, fixtureKit, refusedCheck, waitingSetupID } from "../../src/ui/account-storage-section.states";
import type { AccountStorageSectionState } from "../../src/ui/account-storage-section.states";
import { failureText, useEnrolmentFlows } from "@/hooks/useEnrolmentFlows";
import { StorageRequestError } from "@/lib/account/storage";
import type { AccountKeys, AccountStorageBackend } from "@/lib/account/storage";
import { translate } from "../../src/lib/i18n";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { useHook } from "../../src/state/hooks/use-hook";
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
  if (host.params.outage && state.keys?.keys === "checking") {
    const timer = setTimeout(() => changeKeys({ keys: "offline" }), 50);
    cleanup(() => clearTimeout(timer));
  }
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
    confirmDraft: async (_accountId, check) => {
      if (check !== refusedCheck) return changeKeys({ draft: null, keys: "ready" });
      changeKeys({ generation: 1 });
      throw new StorageRequestError("wrong-check", "wrong");
    },
    startEnrolment: async () => {
      changeKeys({ enrolmentEnded: "expired" });
      return new Promise(() => {});
    },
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

  const flows = useHook(() => useEnrolmentFlows(storage, accounts()[0] ?? null));

  return (
    <View testID={state.id} style={{ width: state.width, direction: state.direction }}>
      <AccountStorageSection
        testID={state.id}
        accounts={state.accounts}
        storage={storage}
        enrolmentFlows={flows()}
        failureMessage={(error) => failureText(translate, error)}
        storageDraft={[kit(), kit.set]}
        onSignOut={async (accountId) => { probe(`${state.id}:sign-out:${accountId}`)(); }}
      />
    </View>
  );
}

export function AccountStorageSectionFixture() {
  bridgeI18n();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {accountStorageSectionStates.map((state) => <StorageState state={state} />)}
    </View>
  );
}
