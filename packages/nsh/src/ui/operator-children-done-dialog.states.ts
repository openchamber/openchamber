type DialogState = {
  id: `operator-children-done-dialog-${string}`;
  width: number;
  height: number;
  locale: "en" | "ar";
  direction: "ltr" | "rtl";
  question: { titles: readonly string[] } | null;
  sheet?: boolean;
};

const desktop = { width: 1280, height: 800, locale: "en", direction: "ltr" } as const;
const longTitle = "Review the accessibility audit and verify the complete keyboard navigation sequence across the session list";

export const operatorChildrenDoneDialogStates = [
  { ...desktop, id: "operator-children-done-dialog-single", question: { titles: ["Review the patch"] } },
  { ...desktop, id: "operator-children-done-dialog-closed", question: null },
  { ...desktop, id: "operator-children-done-dialog-many", question: { titles: ["Review the patch", "Run the tests"] } },
  { ...desktop, id: "operator-children-done-dialog-untitled", question: { titles: [""] } },
  {
    ...desktop,
    id: "operator-children-done-dialog-overflow",
    question: { titles: Array.from({ length: 10 }, (_, index) => `Review pass ${index + 1}`) },
  },
  { ...desktop, id: "operator-children-done-dialog-narrow", width: 360, question: { titles: [longTitle] } },
  {
    ...desktop,
    id: "operator-children-done-dialog-rtl",
    locale: "ar",
    direction: "rtl",
    question: { titles: ["مراجعة النصوص المترجمة والتحقق من التنقل بلوحة المفاتيح في قائمة الجلسات", longTitle, ""] },
  },
  { ...desktop, id: "operator-children-done-dialog-sheet", width: 390, question: { titles: ["Review the patch"] }, sheet: true },
] as const satisfies readonly DialogState[];

export function operatorChildrenDoneDialogState(id?: string | null): DialogState {
  return operatorChildrenDoneDialogStates.find((state) => state.id === id) ?? operatorChildrenDoneDialogStates[0];
}
