import type { MessageSelectionMarkProps } from "./message-selection-mark";

type MessageSelectionMarkState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  selected: boolean | null;
  props: Pick<MessageSelectionMarkProps, "sessionId" | "unitKey" | "kind" | "showCheckbox">;
};

export const selectionFixtureSession = "selection-session";

const prompt = { sessionId: selectionFixtureSession, unitKey: "prompt:first-turn", kind: "prompt" } as const;
const answer = { sessionId: selectionFixtureSession, unitKey: "answer:first-turn", kind: "answer" } as const;
const unselectedAnswer = { ...answer, unitKey: "answer:second-turn" };

export const messageSelectionMarkStates: readonly MessageSelectionMarkState[] = [
  { id: "message-selection-mark-prompt-unselected", width: 320, direction: "ltr", selected: false, props: prompt },
  { id: "message-selection-mark-prompt-selected", width: 320, direction: "ltr", selected: true, props: { ...prompt, unitKey: "prompt:second-turn" } },
  { id: "message-selection-mark-answer-unselected", width: 320, direction: "ltr", selected: false, props: unselectedAnswer },
  { id: "message-selection-mark-answer-selected", width: 320, direction: "ltr", selected: true, props: answer },
  { id: "message-selection-mark-hidden-selected", width: 320, direction: "ltr", selected: true, props: { ...answer, showCheckbox: false } },
  { id: "message-selection-mark-hidden-unselected", width: 320, direction: "ltr", selected: false, props: { ...unselectedAnswer, showCheckbox: false } },
  { id: "message-selection-mark-other-session", width: 320, direction: "ltr", selected: null, props: { ...prompt, sessionId: "other-session" } },
  { id: "message-selection-mark-no-session", width: 320, direction: "ltr", selected: null, props: { ...prompt, sessionId: null } },
  { id: "message-selection-mark-no-unit", width: 320, direction: "ltr", selected: null, props: { ...answer, unitKey: null } },
  { id: "message-selection-mark-narrow", width: 96, direction: "ltr", selected: false, props: {
    ...prompt, unitKey: "prompt:a-turn-with-a-long-key-that-does-not-become-part-of-the-checkbox-label",
  } },
  { id: "message-selection-mark-rtl", width: 320, direction: "rtl", selected: true, props: { ...answer, showCheckbox: true } },
];
