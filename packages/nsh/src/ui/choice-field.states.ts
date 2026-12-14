export type ChoiceFieldState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    name: string;
    label?: string;
    multiple?: boolean;
    options: (string | { label: string; description?: string })[];
  };
  initial: string | string[] | null;
  note: string;
  disabled: boolean;
};

const single = {
  name: "approach",
  label: "Which approach should I take?",
  options: ["Patch the reducer", "Rewrite the sync layer", "Leave it as is"],
};

const multiple = {
  name: "platforms",
  label: "Where should it ship?",
  multiple: true,
  options: [
    { label: "Desktop", description: "macOS, Windows and Linux builds" },
    { label: "Web", description: "The hosted web app and the self-hosted server" },
    { label: "Mobile" },
  ],
};

export const choiceFieldStates: readonly ChoiceFieldState[] = [
  { id: "choice-field-single", width: 360, direction: "ltr", props: single, initial: null, note: "", disabled: false },
  { id: "choice-field-single-chosen", width: 360, direction: "ltr", props: single, initial: "Rewrite the sync layer", note: "", disabled: false },
  { id: "choice-field-multiple", width: 360, direction: "ltr", props: multiple, initial: ["Desktop", "Mobile"], note: "", disabled: false },
  { id: "choice-field-with-note", width: 360, direction: "ltr", props: single, initial: "Patch the reducer", note: "Keep the old path behind a flag", disabled: false },
  { id: "choice-field-disabled", width: 360, direction: "ltr", props: multiple, initial: ["Web"], note: "", disabled: true },
  { id: "choice-field-no-label", width: 360, direction: "ltr", props: { name: "size", options: ["Small", "Large"] }, initial: null, note: "", disabled: false },
  {
    id: "choice-field-narrow",
    width: 200,
    direction: "ltr",
    props: { ...multiple, label: "A question long enough to wrap in a narrow column of the reply" },
    initial: null,
    note: "",
    disabled: false,
  },
  {
    id: "choice-field-rtl",
    width: 360,
    direction: "rtl",
    props: { name: "lang", label: "איזו גישה לבחור?", options: ["לתקן את הבאג", "לכתוב מחדש"] },
    initial: "לכתוב מחדש",
    note: "",
    disabled: false,
  },
];
