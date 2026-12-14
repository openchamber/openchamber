import type { LargeTextPasteChoiceProps } from "./large-text-paste-choice";

export type LargeTextPasteChoiceState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Pick<LargeTextPasteChoiceProps, "kind" | "takeFocus" | "expanded">;
};

export const largeTextPasteChoiceLocale = "fr";

export const largeTextPasteChoiceStates: readonly LargeTextPasteChoiceState[] = [
  { id: "large-text-paste-choice-focused", width: 360, direction: "ltr", props: { kind: "text", takeFocus: true } },
  { id: "large-text-paste-choice-base", width: 360, direction: "ltr", props: { kind: "text", takeFocus: false } },
  { id: "large-text-paste-choice-documents", width: 360, direction: "ltr", props: { kind: "documents", takeFocus: false } },
  { id: "large-text-paste-choice-expanded", width: 360, direction: "ltr", props: { kind: "text", takeFocus: false, expanded: true } },
  { id: "large-text-paste-choice-narrow", width: 300, direction: "ltr", props: { kind: "documents", takeFocus: false } },
  { id: "large-text-paste-choice-rtl", width: 360, direction: "rtl", props: { kind: "text", takeFocus: false } },
];
