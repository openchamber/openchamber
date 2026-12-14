import type { MachineAccount } from "./machine-account-facts";

export const machineAccountFactsLocale = "de";
export const devicesUrl = "https://account.example/account/#devices";

const member: MachineAccount = { siteUrl: "https://account.example", hasKeys: false };
const memberWithKeys: MachineAccount = { ...member, hasKeys: true };

type NoticeState = {
  id: string;
  width: number;
  direction?: "rtl";
  withSetup?: boolean;
  props: { account?: MachineAccount | null; pending?: boolean };
};

export const machineAccountFactsStates: readonly NoticeState[] = [
  { id: "machine-account-facts-setup", width: 420, withSetup: true, props: { account: null } },
  { id: "machine-account-facts-unavailable", width: 420, withSetup: true, props: {} },
  { id: "machine-account-facts-pending", width: 420, withSetup: true, props: { pending: true } },
  { id: "machine-account-facts-member", width: 420, withSetup: true, props: { account: member } },
  { id: "machine-account-facts-nonmember", width: 420, props: { account: null } },
  { id: "machine-account-facts-narrow", width: 184, withSetup: true, props: { account: null } },
  { id: "machine-account-facts-rtl", width: 420, direction: "rtl", withSetup: true, props: { account: null } },
];

type MenuState = {
  id: string;
  account?: MachineAccount | null;
  defaultOpen?: boolean;
  disabled?: boolean;
};

export const machineAccountFactsMenuStates: readonly MenuState[] = [
  { id: "machine-account-facts-menu-absent" },
  { id: "machine-account-facts-menu-nonmember", account: null },
  { id: "machine-account-facts-menu-closed", account: memberWithKeys },
  { id: "machine-account-facts-menu-member", account: member, defaultOpen: true },
  { id: "machine-account-facts-menu-disabled", account: member, defaultOpen: true, disabled: true },
  { id: "machine-account-facts-menu-keys", account: memberWithKeys, defaultOpen: true },
  {
    id: "machine-account-facts-menu-account-path", account: { siteUrl: "http://account.example:8080/old?from=machine#previous", hasKeys: false },
    defaultOpen: true,
  },
  {
    id: "machine-account-facts-menu-blocked-url", account: { siteUrl: "ftp://account.example/download", hasKeys: false },
    defaultOpen: true,
  },
];
