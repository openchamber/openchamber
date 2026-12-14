import type { SharePageGroup } from "@/lib/share-pages/api";

import type { ContactChoiceProps } from "./contact-choice";

export type ContactChoiceState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  recipient: ContactChoiceProps["recipient"];
  initialBusy?: boolean;
  outcome: "success" | "pending" | "error" | "turned-off";
};

export const contactChoiceLocale = "fr";
export const contactChoiceSessionId = "contact-choice-session";
export const contactChoiceCallId = "contact-choice-call";
export const contactChoiceError = "Le service est temporairement indisponible.";
export const contactChoiceRefusal = "Le partage est désactivé.";
export const contactChoiceToastId = "contact-choice-error-toast";

export const contactChoiceStates: readonly ContactChoiceState[] = [
  {
    id: "contact-choice-no-account",
    width: 580,
    direction: "ltr",
    recipient: { recipientId: "no-account", status: "no-account", email: "camille@example.test", label: "Camille" },
    outcome: "success",
  },
  {
    id: "contact-choice-confirm",
    width: 580,
    direction: "ltr",
    recipient: { recipientId: "changed-keys", status: "confirm", email: "camille@example.test", label: "Camille" },
    outcome: "pending",
  },
  {
    id: "contact-choice-busy",
    width: 580,
    direction: "ltr",
    recipient: { recipientId: "pending", status: "no-account", email: null, label: "Camille" },
    initialBusy: true,
    outcome: "pending",
  },
  {
    id: "contact-choice-narrow",
    width: 244,
    direction: "ltr",
    recipient: {
      recipientId: "long-label",
      status: "confirm",
      email: null,
      label: "Camille Alexandre de la Fontaine, équipe documentation et expérience utilisateur",
    },
    outcome: "success",
  },
  {
    id: "contact-choice-rtl",
    width: 580,
    direction: "rtl",
    recipient: { recipientId: "error", status: "confirm", email: null, label: "Camille" },
    outcome: "error",
  },
  {
    id: "contact-choice-turned-off",
    width: 580,
    direction: "ltr",
    recipient: { recipientId: "turned-off", status: "no-account", email: null, label: "Camille" },
    outcome: "turned-off",
  },
];

export function convertedContactChoiceGroup(recipient: ContactChoiceState["recipient"]): SharePageGroup {
  return {
    title: "Contact Choice",
    kind: "message",
    expectAnswer: true,
    summary: null,
    expiresAt: null,
    documentState: "ready",
    message: null,
    plan: null,
    recipients: [{
      ...recipient,
      delivery: "link",
      status: "open",
      link: "https://example.test/contact-choice",
      pin: null,
      expiresAt: null,
      opens: [],
      answeredAt: null,
      answerSummary: null,
      error: null,
    }],
  };
}
