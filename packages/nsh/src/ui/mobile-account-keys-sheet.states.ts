import type { AccountKeysPrompt } from "@/lib/account/accountKeysPrompt";

type MobileAccountKeysSheetState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  props: { prompt: Omit<AccountKeysPrompt, "finish"> | null };
};

const setup = { accountId: "fixture-account", need: "setup" } as const;
const enrolment = { accountId: "fixture-account", need: "enrolment" } as const;

export const mobileAccountKeysSheetStates = [
  { id: "mobile-account-keys-sheet-setup", width: 1280, direction: "ltr", locale: "en", props: { prompt: setup } },
  { id: "mobile-account-keys-sheet-enrolment", width: 1280, direction: "ltr", locale: "en", props: { prompt: enrolment } },
  { id: "mobile-account-keys-sheet-closed", width: 1280, direction: "ltr", locale: "en", props: { prompt: null } },
  { id: "mobile-account-keys-sheet-narrow", width: 320, direction: "ltr", locale: "en", props: { prompt: enrolment } },
  { id: "mobile-account-keys-sheet-rtl", width: 1280, direction: "rtl", locale: "ar", props: { prompt: enrolment } },
] as const satisfies readonly MobileAccountKeysSheetState[];

export function mobileAccountKeysSheetState(id: string | undefined): MobileAccountKeysSheetState {
  return mobileAccountKeysSheetStates.find((state) => state.id === id) ?? mobileAccountKeysSheetStates[0];
}
