import type { FormRequest } from "@/lib/opencode/model";
import type { RecoveredQuestion } from "@/sync/recoverable-questions";

export const FORM_CARD_DIRECTORY = "/project";
export const formCardQuestion: FormRequest = {
  id: "form-card-color", sessionID: "session-1", title: "Pick a color",
  fields: [
    { key: "color", type: "string", title: "Color", required: true, options: [{ value: "red", label: "Red" }, { value: "blue", label: "Blue" }] },
    { key: "note", type: "string", title: "Note" },
  ],
};
export const formCardExternal: FormRequest = {
  ...formCardQuestion,
  fields: [
    { key: "docs", type: "external", title: "Read the guide", url: "https://example.com/guide" },
    { key: "note", type: "string", title: "Note", required: true },
  ],
};
export const formCardConsent: FormRequest = {
  ...formCardQuestion, title: "Web Search", metadata: { kind: "websearch.provider" },
  fields: [{ key: "choice", type: "string", options: [{ value: "allow", label: "Allow" }, { value: "choose", label: "Choose" }, { value: "disable", label: "Disable" }] }],
};

export type FormCardState = {
  id: string;
  form: FormRequest;
  width: number;
  direction: "ltr" | "rtl";
  inChat: boolean;
  offline?: boolean;
  mobile?: boolean;
  locale?: "uk";
  evidence?: RecoveredQuestion["evidence"];
  draft?: string;
};
const BASE: FormCardState = { id: "card-in-chat", form: formCardQuestion, width: 620, direction: "ltr", inChat: true };
export const formCardStates: readonly FormCardState[] = [
  BASE,
  { ...BASE, id: "card-side-sheet", inChat: false },
  { ...BASE, id: "card-offline", offline: true },
  { ...BASE, id: "card-recovered", offline: true, evidence: "tool-interrupted" },
  { ...BASE, id: "card-deferred", evidence: "deferred-on-send" },
  { ...BASE, id: "card-link", form: formCardExternal },
  { ...BASE, id: "card-consent", form: formCardConsent },
  { ...BASE, id: "card-restored", draft: "Saved note" },
  { ...BASE, id: "card-no-title", form: { ...formCardQuestion, title: "" } },
  { ...BASE, id: "card-narrow", width: 320, mobile: true, form: { ...formCardQuestion, title: "A narrow window with a long question title" } },
  { ...BASE, id: "card-rtl", direction: "rtl" },
  { ...BASE, id: "card-uk", locale: "uk" },
];
export const formCardStateOf = (id: string | null) => formCardStates.find((state) => state.id === id) ?? BASE;
export function recoveryOf(state: FormCardState): RecoveredQuestion | undefined {
  if (!state.evidence) return undefined;
  return { form: state.form, sessionID: state.form.sessionID, directory: FORM_CARD_DIRECTORY, toolMessageID: "msg-1", evidence: state.evidence };
}
