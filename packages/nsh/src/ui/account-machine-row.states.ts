import type { AccountMachine } from "@/lib/locations/machine-work-api";

export type AccountMachineRowState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  machine: Pick<AccountMachine, "name" | "serverId" | "state" | "error">;
  busy?: boolean;
  connectable?: boolean;
  window?: "approval" | "connecting";
  windowDisabled?: boolean;
  account?: { siteUrl: string; hasKeys: boolean };
};

const machine = (name: string, state: AccountMachine["state"], error: string | null = null, serverId: string | null = "srv-1"): AccountMachineRowState["machine"] => ({ name, serverId, state, error });

const ACCOUNT = { siteUrl: "https://openchamber.example.com", hasKeys: true };

export const accountMachineRowStates: readonly AccountMachineRowState[] = [
  { id: "account-machine-row-not-connected", width: 420, direction: "ltr", machine: machine("Workshop", "not-connected"), connectable: true },
  { id: "account-machine-row-busy", width: 420, direction: "ltr", machine: machine("Workshop", "not-connected"), connectable: true, busy: true },
  { id: "account-machine-row-connecting", width: 420, direction: "ltr", machine: machine("Workshop", "connecting") },
  { id: "account-machine-row-needs-keys", width: 420, direction: "ltr", machine: machine("Studio", "needs-keys") },
  { id: "account-machine-row-failed", width: 420, direction: "ltr", machine: machine("Studio", "failed", "The machine refused the connection because its certificate changed"), connectable: true },
  { id: "account-machine-row-no-server", width: 420, direction: "ltr", machine: machine("Old laptop", "offline", null, null), connectable: true },
  { id: "account-machine-row-removed", width: 420, direction: "ltr", machine: machine("Old laptop", "removed"), connectable: true, account: ACCOUNT },
  { id: "account-machine-row-no-route", width: 420, direction: "ltr", machine: machine("Phone", "no-route"), window: "approval", account: { ...ACCOUNT, hasKeys: false } },
  { id: "account-machine-row-window", width: 420, direction: "ltr", machine: machine("Workshop", "not-connected"), window: "connecting", windowDisabled: true },
  { id: "account-machine-row-connected", width: 420, direction: "ltr", machine: machine("Workshop", "connected") },
  { id: "account-machine-row-narrow", width: 220, direction: "ltr", machine: machine("A machine with a long name that truncates", "failed", "Timed out"), connectable: true, account: ACCOUNT },
  { id: "account-machine-row-rtl", width: 420, direction: "rtl", machine: machine("ورشة العمل", "not-connected"), connectable: true, account: ACCOUNT },
];
