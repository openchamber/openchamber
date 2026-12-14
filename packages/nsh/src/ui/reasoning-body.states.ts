export type ReasoningBodyState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { text: string; expanded: boolean; streaming: boolean; withActions: boolean };
  render?: "body" | "streaming-body";
  variant?: "assistant" | "tool" | "reasoning";
  maxHeightClassName?: string;
};

const SHORT = "The test failed because the fixture opens the dialog before the store has its providers, so the model field stays empty.";
const LONG = Array.from({ length: 14 }, (_, index) => `Step ${index + 1}: read the next file, check what it imports and whether the unit already ports it.`).join("\n\n");

export const reasoningBodyStates: readonly ReasoningBodyState[] = [
  { id: "reasoning-body-expanded", width: 480, direction: "ltr", props: { text: SHORT, expanded: true, streaming: false, withActions: false } },
  { id: "reasoning-body-collapsed", width: 480, direction: "ltr", props: { text: SHORT, expanded: false, streaming: false, withActions: false } },
  { id: "reasoning-body-actions", width: 480, direction: "ltr", props: { text: SHORT, expanded: true, streaming: false, withActions: true } },
  { id: "reasoning-body-long", width: 480, direction: "ltr", props: { text: LONG, expanded: true, streaming: false, withActions: false } },
  { id: "reasoning-body-streaming", width: 480, direction: "ltr", props: { text: LONG, expanded: true, streaming: true, withActions: false } },
  { id: "reasoning-body-streaming-wrapper", width: 480, direction: "ltr", render: "streaming-body", props: { text: SHORT, expanded: true, streaming: false, withActions: false } },
  { id: "reasoning-body-assistant-short-box", width: 480, direction: "ltr", variant: "assistant", maxHeightClassName: "max-h-40", props: { text: LONG, expanded: true, streaming: false, withActions: false } },
  { id: "reasoning-body-narrow", width: 200, direction: "ltr", props: { text: SHORT, expanded: true, streaming: false, withActions: false } },
  { id: "reasoning-body-rtl", width: 480, direction: "rtl", props: { text: SHORT, expanded: true, streaming: false, withActions: false } },
];
