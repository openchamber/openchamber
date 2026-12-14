import type { AccountConsentPromptProps } from "./account-consent-prompt";

export type AccountConsentPromptState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  props: Pick<AccountConsentPromptProps, "current" | "answering" | "failed">;
  bottomSheet?: boolean;
  afterAnswer?: "close";
};

const request = {
  id: "fixture-request",
  hub: "Studio workstation",
  email: "alex@example.test",
  expiresAt: Date.now() + 5 * 60_000,
};
const longRequest = {
  ...request,
  hub: "Studio workstation in the shared design and research lab",
  email: "alex.research@example.test",
};
const desktop = { width: 1280, height: 800, direction: "ltr", locale: "en" } as const;

export const accountConsentPromptStates: readonly AccountConsentPromptState[] = [
  { ...desktop, id: "account-consent-prompt-base", props: { current: request } },
  { ...desktop, id: "account-consent-prompt-empty", props: {} },
  { ...desktop, id: "account-consent-prompt-no-email", props: { current: { ...request, email: null } }, afterAnswer: "close" },
  { ...desktop, id: "account-consent-prompt-allowing", props: { current: request, answering: true } },
  { ...desktop, id: "account-consent-prompt-declining", props: { current: request, answering: false } },
  { ...desktop, id: "account-consent-prompt-failed", props: { current: request, failed: true }, afterAnswer: "close" },
  { ...desktop, id: "account-consent-prompt-narrow", width: 390, props: { current: longRequest } },
  { ...desktop, id: "account-consent-prompt-mobile", width: 390, bottomSheet: true, props: { current: longRequest } },
  { ...desktop, id: "account-consent-prompt-rtl", direction: "rtl", locale: "ar", props: { current: longRequest } },
];

export function accountConsentPromptState(id?: string) {
  return accountConsentPromptStates.find((state) => state.id === id) ?? accountConsentPromptStates[0];
}
