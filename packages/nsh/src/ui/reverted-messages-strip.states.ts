export type RevertedPrompt =
  | { kind: "text" | "quote" | "file" | "subagent"; value: string }
  | { kind: "empty" };

export type RevertedMessagesStripState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  prompts: readonly RevertedPrompt[];
  expanded?: boolean;
  takenBack?: boolean;
  restore?: "pending" | "fail";
};

const single = [{ kind: "text", value: "Try the other approach" }] as const;
const multiple = [{ kind: "text", value: "First" }, { kind: "text", value: "Second" }] as const;

export const revertedMessagesStripStates: readonly RevertedMessagesStripState[] = [
  { id: "reverted-messages-strip-empty", width: 320, direction: "ltr", prompts: [] },
  { id: "reverted-messages-strip-single", width: 320, direction: "ltr", prompts: single },
  { id: "reverted-messages-strip-multiple", width: 320, direction: "ltr", prompts: multiple },
  { id: "reverted-messages-strip-expanded", width: 320, direction: "ltr", prompts: multiple, expanded: true },
  { id: "reverted-messages-strip-pending", width: 320, direction: "ltr", prompts: single, restore: "pending" },
  { id: "reverted-messages-strip-failure", width: 320, direction: "ltr", prompts: multiple, restore: "fail" },
  { id: "reverted-messages-strip-taken-back", width: 320, direction: "ltr", prompts: single, takenBack: true },
  { id: "reverted-messages-strip-quote", width: 320, direction: "ltr", prompts: [{ kind: "quote", value: "the earlier answer" }] },
  { id: "reverted-messages-strip-file", width: 320, direction: "ltr", prompts: [{ kind: "file", value: "docs/notes.pdf" }] },
  { id: "reverted-messages-strip-no-text", width: 320, direction: "ltr", prompts: [{ kind: "empty" }] },
  { id: "reverted-messages-strip-subagent", width: 320, direction: "ltr", prompts: [{ kind: "subagent", value: "Review project layout" }] },
  {
    id: "reverted-messages-strip-narrow", width: 160, direction: "ltr",
    prompts: [{ kind: "text", value: "Try the other approach and check the response summary before returning to the editor." }],
  },
  {
    id: "reverted-messages-strip-rtl", width: 320, direction: "rtl",
    prompts: [{ kind: "text", value: "جرّب الطريقة الأخرى وتحقق من ملخص الرد قبل العودة إلى المحرر." }],
  },
  {
    id: "reverted-messages-strip-overflow", width: 320, direction: "ltr", expanded: true,
    prompts: Array.from({ length: 6 }, (_, index) => ({ kind: "text", value: `Reverted prompt ${index + 1}` })),
  },
];

export const revertedPromptID = (index: number) => `message-${index + 1}`;

export function revertedBoundaryOf(state: RevertedMessagesStripState) {
  if (!state.prompts.length) return undefined;
  return state.prompts[0].kind === "quote" ? "quote-1" : revertedPromptID(0);
}
