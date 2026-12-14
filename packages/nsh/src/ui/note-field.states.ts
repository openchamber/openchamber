type Frame = { id: string; width: number; direction: "ltr" | "rtl" };

type NoteState =
  | { kind: "form"; open?: boolean }
  | { kind: "field"; value: string; rows: number; disabled?: boolean }
  | { kind: "short"; value: string; rows: number }
  | { kind: "answer"; note: string; disabled?: boolean };

export const noteFieldStates: readonly (Frame & NoteState)[] = [
  { id: "note-field-closed", kind: "form", width: 320, direction: "ltr" },
  { id: "note-field-open", kind: "form", open: true, width: 320, direction: "ltr" },
  { id: "note-field-no-submit", kind: "field", value: "", rows: 2, width: 320, direction: "ltr" },
  { id: "note-field-disabled", kind: "field", value: "Keep the change small.", rows: 1, disabled: true, width: 320, direction: "ltr" },
  { id: "note-field-narrow-rtl", kind: "field", value: "أبقِ التغيير صغيرًا.\nيرجى الحفاظ على الإعدادات الحالية وذكر أي خطوات يجب إكمالها قبل النشر.", rows: 3, width: 160, direction: "rtl" },
  { id: "note-field-short", kind: "short", value: "", rows: 2, width: 220, direction: "ltr" },
  { id: "note-field-answer", kind: "answer", note: "Keep the change small.", width: 200, direction: "rtl" },
  { id: "note-field-answer-blank", kind: "answer", note: " \n\t ", width: 200, direction: "ltr" },
  { id: "note-field-answer-disabled", kind: "answer", note: "Keep the change small.", disabled: true, width: 200, direction: "ltr" },
];
