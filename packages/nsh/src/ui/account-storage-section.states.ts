import type { AccountSummary } from "@/lib/account/status";
import type { AccountKeys, SyncStatus } from "@/lib/account/storage";

export type AccountStorageSectionState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  accounts: AccountSummary[];
  keys: AccountKeys | null;
  loadFailed: boolean;
  sync: SyncStatus;
};

export const fixtureKit = "TEST-AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-GGGG-HHHH-IIII";
export const refusedCheck = "ABCD";
export const waitingSetupID = "account-storage-section-setup-waits";

function state(
  name: string,
  keyState: AccountKeys["keys"] | null,
  options: {
    width?: number;
    direction?: "rtl";
    signedOut?: boolean;
    loadFailed?: boolean;
    export?: boolean;
    secrets?: boolean;
    multiple?: boolean;
    keys?: Partial<AccountKeys>;
  } = {},
): AccountStorageSectionState {
  const id = `account-storage-section-${name}`;
  const account: AccountSummary = {
    id, email: options.multiple ? "حساب-مزامنة-الإعدادات-على-الأجهزة@example.test" : "sync@example.test",
    firstName: null, lastName: null, hasAvatar: false, managedBy: null,
    siteUrl: "https://example.test", signedInAt: 0, checkedAt: 0, owner: true,
  };
  return {
    id,
    width: options.width ?? 560,
    direction: options.direction ?? "ltr",
    accounts: options.signedOut ? [] : options.multiple ? [{ ...account, id: `${id}-other`, email: "other@example.test" }, account] : [account],
    keys: keyState ? {
      accountId: id, keys: keyState, syncs: true, draft: null, enrolment: null,
      enrolmentEnded: null, pendingEnrolments: [], devices: [], generation: 0,
      waitingRevocations: 0, error: null, ...options.keys,
    } : null,
    loadFailed: options.loadFailed ?? false,
    sync: {
      configured: true,
      policy: { accountSync: options.export ?? false, accountSyncSecrets: options.secrets ?? false },
      kinds: {},
      status: null,
    },
  };
}

export const accountStorageSectionStates: readonly AccountStorageSectionState[] = [
  state("setup", "needs-setup"),
  state("setup-waits", "needs-setup"),
  state("narrow", "needs-setup", { width: 260 }),
  state("rtl", "needs-setup", { direction: "rtl", multiple: true }),
  state("signed-out", null, { signedOut: true }),
  state("loading", null),
  state("offline-load", null, { loadFailed: true }),
  state("checking-keys", "checking"),
  state("offline-keys", "offline"),
  state("join", "needs-enrolment"),
  state("approval", "waiting-approval", { keys: { enrolment: { code: "ABCD-1234", expiresAt: 0, match: "MAPLE" } } }),
  state("approval-without-code", "waiting-approval"),
  state("ready", "ready", { export: true }),
  state("ready-without-export", "ready"),
  state("rotating", "rotating", { export: true, secrets: true }),
  state("recovery-setup", "needs-setup", { keys: { draft: "setup" } }),
  state("recovery-rotate", "rotating", { keys: { draft: "new-kit" }, export: true }),
  state("unreadable", "keys-unreadable"),
  state("revoked", "revoked"),
  state("forked", "fork-detected"),
  state("reset", "incarnation-changed"),
  state("unsupported", "unsupported-format"),
];
