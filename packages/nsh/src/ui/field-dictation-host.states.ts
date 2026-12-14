export type FieldDictationHostState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    error?: string;
    partialTranscript?: string;
    showFailureToast?: false;
    recording?: boolean;
  };
};

export const fieldDictationHostStates: readonly FieldDictationHostState[] = [
  { id: "field-dictation-host-empty", width: 280, direction: "ltr", props: {} },
  { id: "field-dictation-host-recording", width: 280, direction: "ltr", props: { recording: true } },
  {
    id: "field-dictation-host-discard",
    width: 280,
    direction: "ltr",
    props: { error: "The transcription service disconnected.", partialTranscript: "   " },
  },
  {
    id: "field-dictation-host-narrow",
    width: 132,
    direction: "ltr",
    props: {
      error: "Connection lost.",
      partialTranscript: "The beginning of the note",
    },
  },
  {
    id: "field-dictation-host-long",
    width: 810,
    direction: "ltr",
    props: {
      error: "The transcription service disconnected before it could return the final transcript. The audio is still available to retry.",
    },
  },
  {
    id: "field-dictation-host-rtl",
    width: 640,
    direction: "rtl",
    props: {
      error: "انقطع الاتصال بخدمة النسخ الصوتي قبل وصول النص النهائي. ما زال التسجيل متاحًا لإعادة المحاولة.",
      partialTranscript: "بداية الملاحظة",
    },
  },
  {
    id: "field-dictation-host-inline",
    width: 280,
    direction: "ltr",
    props: { error: "The editor handles recovery.", showFailureToast: false },
  },
];

export const heldTranscript = "The completed note";
