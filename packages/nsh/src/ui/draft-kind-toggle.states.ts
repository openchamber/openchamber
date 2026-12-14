export type DraftKindToggleState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  fixture?: "translated" | "vscode";
  props: {
    compact?: boolean;
    isVSCodeRuntime?: boolean;
    shortcut?: string;
  };
  lead?: boolean;
  locale?: "ar";
};

export const draftKindToggleStates: readonly DraftKindToggleState[] = [
  { id: "draft-kind-toggle-base", width: 320, direction: "ltr", props: {} },
  { id: "draft-kind-toggle-compact", width: 320, direction: "ltr", props: { compact: true } },
  { id: "draft-kind-toggle-narrow", width: 100, direction: "ltr", props: {} },
  { id: "draft-kind-toggle-rtl", width: 320, direction: "rtl", props: {} },
  {
    id: "draft-kind-toggle-arabic",
    fixture: "translated",
    width: 100,
    direction: "rtl",
    props: { compact: true, shortcut: "" },
    lead: true,
    locale: "ar",
  },
  {
    id: "draft-kind-toggle-hidden",
    fixture: "vscode",
    width: 320,
    direction: "ltr",
    props: { isVSCodeRuntime: true },
  },
];
