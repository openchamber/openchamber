import type { ReceivedPage } from "@/lib/received-pages/api";

type PinPromptOutcome = "opened" | "pending" | "wrong" | "unknown-attempts" | "locked" | "failed" | "sharing-off";

export type PinPromptState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  outcome: PinPromptOutcome;
  props: {
    receivedId: string;
    centered?: boolean;
  };
};

export const pinPromptStates: readonly PinPromptState[] = [
  { id: "pin-prompt-base", width: 384, direction: "ltr", outcome: "opened", props: { receivedId: "example-opened" } },
  { id: "pin-prompt-centered", width: 384, direction: "ltr", outcome: "wrong", props: { receivedId: "example-wrong", centered: true } },
  { id: "pin-prompt-narrow", width: 210, direction: "ltr", outcome: "unknown-attempts", props: { receivedId: "example-unknown" } },
  { id: "pin-prompt-rtl", width: 384, direction: "rtl", outcome: "failed", props: { receivedId: "example-failed" } },
  { id: "pin-prompt-pending", width: 384, direction: "ltr", outcome: "pending", props: { receivedId: "example-pending" } },
  { id: "pin-prompt-locked", width: 384, direction: "ltr", outcome: "locked", props: { receivedId: "example-locked" } },
  { id: "pin-prompt-policy", width: 384, direction: "ltr", outcome: "sharing-off", props: { receivedId: "example-sharing-off" } },
];

export const pinPromptLocale = "de";
export const sharingOffMessage = "Sharing is off";

export function pinPromptPage({ props, outcome }: PinPromptState): ReceivedPage {
  return {
    receivedId: props.receivedId,
    shareId: null,
    host: "fixture.invalid",
    status: outcome === "locked" ? "locked" : "open",
    kind: null,
    wantsAnswer: false,
    expiresAt: null,
    attemptsLeft: outcome === "wrong" ? 2 : outcome === "locked" ? 0 : null,
    opened: outcome === "opened",
    title: null,
    source: null,
    answer: null,
    via: "link",
    sender: null,
    pinRejected: outcome === "wrong" || outcome === "unknown-attempts" || outcome === "locked",
  };
}
