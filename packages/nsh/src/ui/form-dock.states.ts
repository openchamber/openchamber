import type { FormRequest } from "@/lib/opencode/model";

export const FORM_DIRECTORY = "/project";
export const FORM_SESSION = "session-1";
export const formChoice: FormRequest = {
  id: "form-1", sessionID: FORM_SESSION, title: "Pick a color",
  fields: [
    { key: "color", type: "string", title: "Color", required: true, options: [{ value: "red", label: "Red" }, { value: "blue", label: "Blue" }] },
    { key: "note", type: "string", title: "Note" },
  ],
};
export const formNote: FormRequest = { id: "form-note", sessionID: FORM_SESSION, title: "A note", fields: [{ key: "note", type: "string", title: "Note", required: true }] };
export const formExternal: FormRequest = { id: "form-link", sessionID: FORM_SESSION, title: "Review", fields: [{ key: "link", type: "external", title: "Documentation", description: "Read **the guide** first.", url: "https://example.com/guide" }] };
export const formConsent: FormRequest = {
  id: "form-consent", sessionID: FORM_SESSION, title: "Web search", metadata: { kind: "websearch.provider" },
  fields: [{ key: "choice", type: "string", options: [{ value: "allow", label: "Allow" }, { value: "choose", label: "Choose" }, { value: "disable", label: "Disable" }] }],
};
export const formRecovered: FormRequest = { ...formNote, metadata: { kind: "question", tool: { messageID: "msg-ask", id: "tool-ask" } } };

export type FormDockState = {
  id: string;
  mode: "dock" | "reading" | "in-chat";
  forms: FormRequest[];
  width: number;
  direction: "ltr" | "rtl";
  offline?: boolean;
  hidden?: boolean;
  locale?: "uk";
  recovery?: "tool-interrupted" | "deferred-on-send";
  step?: number;
  answer?: string;
};
const OPEN: FormDockState = { id: "dock-open", mode: "dock", forms: [formChoice], width: 620, direction: "ltr" };
export const formDockStates: readonly FormDockState[] = [
  OPEN,
  { ...OPEN, id: "dock-absent", forms: [] },
  { ...OPEN, id: "dock-hidden", hidden: true },
  { ...OPEN, id: "dock-reading", mode: "reading" },
  { ...OPEN, id: "dock-pointer", mode: "in-chat", forms: [formChoice, formNote] },
  { ...OPEN, id: "dock-queued", forms: [formChoice, formNote] },
  { ...OPEN, id: "dock-disabled", forms: [formNote] },
  { ...OPEN, id: "dock-offline", offline: true, forms: [formNote], answer: "Draft note" },
  { ...OPEN, id: "dock-link", forms: [formExternal] },
  { ...OPEN, id: "dock-consent", forms: [formConsent] },
  { ...OPEN, id: "dock-recovered", forms: [], recovery: "tool-interrupted" },
  { ...OPEN, id: "dock-deferred", forms: [], recovery: "deferred-on-send" },
  { ...OPEN, id: "dock-restored", step: 1, answer: "Restored note" },
  { ...OPEN, id: "dock-untitled", forms: [{ ...formNote, title: "" }] },
  { ...OPEN, id: "dock-narrow", width: 320, forms: [{ ...formChoice, title: "A title that has to fit beside the controls in a narrow composer" }] },
  { ...OPEN, id: "dock-crowded", width: 390, forms: [{ ...formChoice, title: "A title that gives way to the steps", fields: [...formChoice.fields, ...["three", "four", "five"].map((key) => ({ key, type: "string" as const, title: key }))] }, formNote] },
  { ...OPEN, id: "dock-rtl", direction: "rtl" },
  { ...OPEN, id: "dock-uk", locale: "uk" },
];
export const formDockStateOf = (id: string | null) => formDockStates.find((state) => state.id === id) ?? OPEN;
