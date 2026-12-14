import type { FormRequest } from "@/lib/opencode/model";
import type { RecoveredQuestion } from "@/sync/recoverable-questions";

export const transcriptFormsDirectory = "/fixture";

export type TranscriptFormsState = {
  id: string;
  sessionId: string;
  width: number;
  direction: "ltr" | "rtl";
  forms: FormRequest[];
  recovered: RecoveredQuestion[];
};

function state(name: string, titles: string[], evidence: RecoveredQuestion["evidence"][] = [], rtl = false): TranscriptFormsState {
  const id = `transcript-forms-${name}`;
  const form = (id: string, title: string): FormRequest => ({
    id,
    sessionID: name,
    title,
    fields: [
      { key: "color", type: "string", title: "Color", required: true, options: [{ value: "red", label: "Red" }, { value: "blue", label: "Blue" }] },
      { key: "note", type: "string", title: "Note" },
    ],
  });
  return {
    id,
    sessionId: name,
    width: rtl ? 230 : 360,
    direction: rtl ? "rtl" : "ltr",
    forms: titles.map((title, index) => form(`form-${index + 1}`, title)),
    recovered: evidence.map((reason, index) => {
      const toolMessageID = `${name}-message-${index}`;
      return {
        form: form(`earlier-${index + 1}`, "An earlier question"),
        directory: transcriptFormsDirectory,
        sessionID: name,
        toolMessageID,
        evidence: reason,
      };
    }),
  };
}

export const transcriptFormsStates = [
  state("empty", []),
  state("pending", ["Pick a color", "Pick another"]),
  state("recovered", [], ["deferred-on-send", "tool-interrupted"]),
  state("mixed", ["Pick a color"], ["deferred-on-send"]),
  state("rtl", ["أي لون تريد أن تختار لهذا المشروع؟"], [], true),
];
