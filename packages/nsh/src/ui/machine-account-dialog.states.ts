import type { MachineProvisionJob } from "@/lib/locations/machine-work-api";

export const MACHINE_ACCOUNT_UNIT = "machine-account-dialog";

export type MachineAccountDialogState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  machine: { id: string; name: string };
  autoStart: boolean;
  job: MachineProvisionJob | null;
  starting?: boolean;
  requestError?: "known" | "generic";
  matchFailure?: boolean;
  cancelFailure?: boolean;
};

const account = { accountId: "fixture-account", email: "operator@example.test" };
const signIn = {
  userCode: "ABC-123",
  verificationUri: "https://example.test/approve",
  verificationUriComplete: "https://example.test/approve?fixture=1",
  expiresAt: 0,
};
const enrolment = { code: "817204", link: "", expiresAt: 0, match: null };
const remoteLogins = [
  { provider: "github", account: "maintainer", label: "maintainer@example.test", instance: null },
  { provider: "custom", account: "colleague", label: "colleague-with-a-long-name-in-a-separate-workspace@example.test", instance: null },
];

function state(
  suffix: string,
  progress: Partial<MachineProvisionJob> | null,
  options: Partial<MachineAccountDialogState> = {},
): MachineAccountDialogState {
  const id = `${MACHINE_ACCOUNT_UNIT}-${suffix}`;
  const machine = { id, name: "Workshop" };
  return {
    id, machine, width: 416, height: 352, direction: "ltr", autoStart: false,
    job: progress && {
      nodeId: id, state: "running", awaitingConsent: false, signIn: null, account: null,
      storageNotSetUp: false, enrolment: null, invited: false, awaitingMatch: false, keysReady: false,
      syncing: null, synced: null, logins: [], syncOff: false, error: null, startedAt: 0,
      ...progress,
    },
    ...options,
  };
}

export const consentState = state("consent", { awaitingConsent: true });
export const syncingState = state("syncing", { account, keysReady: true, syncing: [
  "themes", "magic-prompts", "snippets", "agents", "commands", "skills", "plugins", "skill-catalogs",
] });
export const declinedState = state("declined", {
  state: "failed", error: { code: "consent_declined", message: "Declined at the fixture machine." },
});
export const timeoutState = state("timeout", {
  state: "failed", error: { code: "consent_timeout", message: "Timeout at the fixture machine." },
});

export const requestFailure = { code: "ssh_not_connected", error: "Fixture transport failure." };

export const machineAccountDialogStates = [
  state("idle", null),
  consentState,
  state("starting", null, { autoStart: true, starting: true, height: 220 }),
  state("request-error", null, { autoStart: true, requestError: "generic" }),
  state("sign-in-code", { signIn }, { height: 392 }),
  state("sign-in-fallback", { signIn: { ...signIn, verificationUriComplete: null } }, { height: 392 }),
  state("sign-in-no-url", { signIn: { ...signIn, verificationUri: "", verificationUriComplete: null } }),
  state("keys-storage", { account, storageNotSetUp: true }),
  state("keys-match", { account, enrolment: { ...enrolment, match: "AB1685" }, awaitingMatch: true }, { height: 392 }),
  state("keys-code", { account, enrolment }, { height: 392 }),
  state("keys-invited", { account, enrolment, invited: true }),
  syncingState,
  state("sync-result-zero", { state: "done", account, keysReady: true, synced: { kinds: 0, held: 0 } }),
  state("done", { state: "done", account, keysReady: true, synced: { kinds: 4, held: 2 }, logins: remoteLogins }, { height: 464 }),
  state("sync-off", { state: "done", account, keysReady: true, syncOff: true }),
  declinedState,
  timeoutState,
  state("keys-failed", { state: "failed", account, error: { code: "fixture-error", message: "The keys could not be read." } }),
  state("sync-failed", { state: "failed", account, keysReady: true, error: { code: "fixture-error", message: "The sync was interrupted." } }),
  state("cancelled", { state: "cancelled" }),
  state("match-error", { account, enrolment: { ...enrolment, match: "AB1685" }, awaitingMatch: true }, { height: 410, matchFailure: true, cancelFailure: true }),
  state("narrow", { state: "done", account, keysReady: true, synced: { kinds: 4, held: 2 }, logins: remoteLogins }, {
    width: 320,
    height: 520,
    machine: { id: `${MACHINE_ACCOUNT_UNIT}-narrow`, name: "Дослідницька станція віддаленої команди" },
  }),
  state("rtl", { state: "done", account, keysReady: true, synced: { kinds: 2, held: 1 }, logins: remoteLogins }, {
    width: 416,
    height: 464,
    direction: "rtl",
    machine: { id: `${MACHINE_ACCOUNT_UNIT}-rtl`, name: "محطة العمل لفريق التصميم" },
  }),
] as const;

export function accountFixtureLocale(state?: MachineAccountDialogState) {
  return state ? state.direction === "rtl" ? "ar" : "en" : "uk";
}

export function accountFixtureFrames(state?: MachineAccountDialogState) {
  if (state) return { width: state.width, height: state.height, cells: [{ state, left: 0, top: 0 }] };
  const rowBottoms = [0, 0, 0, 0];
  const cells = machineAccountDialogStates.map((item) => {
    const top = Math.min(...rowBottoms);
    const column = rowBottoms.indexOf(top);
    rowBottoms[column] += item.height + 12;
    return { state: item, left: column * 428, top };
  });
  return { width: 1700, height: Math.max(...rowBottoms) - 12, cells };
}
