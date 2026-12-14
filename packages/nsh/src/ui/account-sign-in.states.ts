export type AccountSignInState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  reported: { available?: boolean; ended?: string } | undefined;
  tunnel: boolean;
};

export const accountSignInStates: readonly AccountSignInState[] = [
  { id: "account-sign-in-offered", width: 320, direction: "ltr", reported: { available: true }, tunnel: false },
  { id: "account-sign-in-removed", width: 320, direction: "ltr", reported: { available: true, ended: "browser_removed" }, tunnel: false },
  { id: "account-sign-in-unavailable", width: 320, direction: "ltr", reported: { available: false }, tunnel: false },
  { id: "account-sign-in-unreported", width: 320, direction: "ltr", reported: undefined, tunnel: true },
  { id: "account-sign-in-narrow", width: 180, direction: "ltr", reported: { available: true, ended: "browser_removed" }, tunnel: false },
  { id: "account-sign-in-rtl", width: 320, direction: "rtl", reported: { available: true, ended: "browser_removed" }, tunnel: false },
];
