import type { AccountKeysNeed } from "@/lib/account/accountKeysPrompt";

export type AccountKeysDialogState = {
  id: string;
  width: number;
  height: number;
  locale: "en" | "ar";
  direction: "ltr" | "rtl";
  need: AccountKeysNeed | null;
};

const desktop = { width: 1280, height: 800, locale: "en", direction: "ltr" } as const;

export const accountKeysDialogStates = [
  { ...desktop, id: "account-keys-dialog", need: "setup" },
  { ...desktop, id: "account-keys-dialog-enrolment", need: "enrolment" },
  { ...desktop, id: "account-keys-dialog-closed", need: null },
  { ...desktop, id: "account-keys-dialog-narrow", need: "enrolment", width: 256, height: 600 },
  { ...desktop, id: "account-keys-dialog-rtl", need: "setup", locale: "ar", direction: "rtl" },
] satisfies readonly AccountKeysDialogState[];

export const accountKeysFixtureAccountId = "fixture-account";
export const accountKeysFixtureOpenKey = "settings.account.machines.keys.enrolmentTitle";
