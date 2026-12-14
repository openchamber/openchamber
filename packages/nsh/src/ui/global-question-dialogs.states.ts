export type GlobalQuestionDialogsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
};

export const globalQuestionDialogsStates: readonly GlobalQuestionDialogsState[] = [
  { id: "global-question-dialogs-base", width: 320, direction: "ltr" },
  { id: "global-question-dialogs-narrow", width: 160, direction: "ltr" },
  { id: "global-question-dialogs-rtl", width: 320, direction: "rtl" },
];
