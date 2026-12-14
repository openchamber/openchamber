import type { AccountKeys } from "@/lib/account/storage";

export type AccountKeysPanelState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  accountId: string;
  keys: AccountKeys | null;
  kit?: string;
};

export const ACCOUNT_KEYS_PANEL_EMAIL_DOMAIN = "example.com";

export const accountKeysPanelEmail = (accountId: string): string => `${accountId}@${ACCOUNT_KEYS_PANEL_EMAIL_DOMAIN}`;

export const ACCOUNT_KEYS_FIXTURE_KIT = "OCKIT-1-TEST-ONLY-NOT-A-KEY";

const keys = (accountId: string, state: AccountKeys["keys"], extra: Partial<AccountKeys> = {}): AccountKeys => ({
  accountId,
  keys: state,
  syncs: false,
  draft: null,
  enrolment: null,
  enrolmentEnded: null,
  pendingEnrolments: [],
  devices: [{ id: `${accountId}-device`, name: "MacBook Pro", kind: "desktop", current: true }],
  generation: 1,
  waitingRevocations: 0,
  error: null,
  ...extra,
});

const state = (id: string, accountId: string, entry: AccountKeys | null, options: { width?: number; direction?: "ltr" | "rtl"; kit?: string } = {}): AccountKeysPanelState => ({
  id,
  width: options.width ?? 420,
  direction: options.direction ?? "ltr",
  accountId,
  keys: entry,
  kit: options.kit,
});

export const accountKeysPanelStates: readonly AccountKeysPanelState[] = [
  state("account-keys-panel-missing", "acct-missing", null),
  state("account-keys-panel-checking", "acct-checking", keys("acct-checking", "checking")),
  state("account-keys-panel-offline", "acct-offline", keys("acct-offline", "offline")),
  state("account-keys-panel-setup", "acct-setup", keys("acct-setup", "needs-setup")),
  state("account-keys-panel-enrolment", "acct-enrolment", keys("acct-enrolment", "needs-enrolment")),
  state("account-keys-panel-waiting", "acct-waiting", keys("acct-waiting", "waiting-approval", {
    enrolment: { code: "482913", expiresAt: 4102444800000, check: null, match: null, matchConfirmed: false },
  })),
  state("account-keys-panel-kit", "acct-kit", keys("acct-kit", "needs-setup", { draft: "setup" }), { kit: ACCOUNT_KEYS_FIXTURE_KIT }),
  state("account-keys-panel-revoked", "acct-revoked", keys("acct-revoked", "revoked")),
  state("account-keys-panel-fork", "acct-fork", keys("acct-fork", "fork-detected")),
  state("account-keys-panel-update", "acct-update", keys("acct-update", "unsupported-format")),
  state("account-keys-panel-ready", "acct-ready", keys("acct-ready", "ready")),
  state("account-keys-panel-rotating", "acct-rotating", keys("acct-rotating", "rotating")),
  state("account-keys-panel-waiting-without-code", "acct-waiting-without-code", keys("acct-waiting-without-code", "waiting-approval")),
  state("account-keys-panel-narrow", "acct-narrow", keys("acct-narrow", "needs-setup"), { width: 200 }),
  state("account-keys-panel-rtl", "acct-rtl", keys("acct-rtl", "needs-setup"), { direction: "rtl" }),
];
