import type { AccountStatus, AccountSummary, SignInState } from "@/lib/account/status";
import type { AccountKeys, SyncStatus } from "@/lib/account/storage";

export const account = {
  id: "acc-test", email: "test@example.test", firstName: null, lastName: null, hasAvatar: false, managedBy: null,
  siteUrl: "https://openchamber.example.test", signedInAt: 1, checkedAt: 1, owner: true,
} satisfies AccountSummary;

const namedAccount: AccountSummary = {
  ...account, id: "acc-named", email: "team@example.test", owner: false, firstName: "Dana",
  lastName: "Example", hasAvatar: true, managedBy: "Workspace team",
};

export const flow: SignInState = {
  state: "waiting",
  userCode: "TEST-CODE",
  verificationUri: "https://openchamber.example.test/device",
  verificationUriComplete: "https://openchamber.example.test/device?code=TEST-CODE",
  expiresAt: 600_000,
};
export const pixel = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j4WQAAAAASUVORK5CYII=";

const signedIn: AccountStatus = {
  available: true, apiHost: "openchamber.example.test", production: true,
  accounts: [account], signIn: null, reachable: true, machine: null,
};
const signedOut: AccountStatus = { ...signedIn, accounts: [] };

type Case = {
  id: string; width: number; status: AccountStatus | null; variant?: "failure" | "phone" | "translated" | "offline" | "starting" | "cancelling" | "signing-out";
};

export const accountPageStates: readonly Case[] = [
  { id: "account-page", width: 760, status: signedIn },
  { id: "account-page-loading", width: 760, status: null },
  { id: "account-page-load-failed", width: 760, status: null, variant: "failure" },
  { id: "account-page-enterprise", width: 760, status: { available: false, reason: "enterprise_mode" } },
  { id: "account-page-not-launched", width: 760, status: { available: false, reason: "not_launched" } },
  { id: "account-page-signed-out", width: 760, status: signedOut },
  { id: "account-page-waiting", width: 760, status: { ...signedOut, signIn: flow } },
  { id: "account-page-waiting-with-account", width: 760, status: { ...signedIn, signIn: flow } },
  { id: "account-page-denied", width: 760, status: { ...signedOut, signIn: { ...flow, state: "denied" } } },
  { id: "account-page-expired", width: 760, status: { ...signedOut, signIn: { ...flow, state: "expired" } } },
  { id: "account-page-flow-failed", width: 760, status: { ...signedOut, signIn: { ...flow, state: "failed" } } },
  { id: "account-page-unreachable", width: 760, status: { ...signedIn, reachable: false } },
  { id: "account-page-conflict", width: 760, status: { ...signedIn, machine: { instanceId: null, relay: "conflict" } } },
  { id: "account-page-team", width: 760, status: { ...signedIn, production: false, accounts: [account, namedAccount] } },
  { id: "account-page-phone", width: 360, status: signedIn, variant: "phone" },
  { id: "account-page-rtl", width: 330, status: { ...signedIn, accounts: [account, { ...namedAccount, firstName: "ليلى", lastName: "صاحبة الحساب" }] }, variant: "translated" },
  { id: "account-page-offline-signout", width: 760, status: signedIn, variant: "offline" },
  { id: "account-page-starting", width: 760, status: signedOut, variant: "starting" },
  { id: "account-page-cancelling", width: 760, status: { ...signedOut, signIn: flow }, variant: "cancelling" },
  { id: "account-page-signing-out", width: 760, status: signedIn, variant: "signing-out" },
];

export type AccountCase = typeof accountPageStates[number];

export const accountKeys: AccountKeys[] = [{
  accountId: account.id, keys: "ready", syncs: true, draft: null, enrolment: null, enrolmentEnded: null,
  pendingEnrolments: [{ id: "pending-1", deviceId: "pending-device", deviceName: "New laptop", kind: "desktop", createdAt: 1 }],
  devices: [{ id: "device-old", name: "Old laptop", kind: "desktop", current: false }],
  generation: 1, waitingRevocations: 0, error: null,
}];

export const syncStatus: SyncStatus = { configured: false, policy: { accountSync: true, accountSyncSecrets: false }, kinds: {}, status: null };
