export type CommandOutputState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    output: string;
    language: string;
  };
};

export const commandOutputStates: readonly CommandOutputState[] = [
  { id: "command-output-base", width: 320, direction: "ltr", props: { output: "ready\n  save <draft> & close", language: "text" } },
  { id: "command-output-highlighted", width: 320, direction: "ltr", props: { output: "const ready = true;", language: "JavaScript" } },
  { id: "command-output-empty", width: 320, direction: "ltr", props: { output: "", language: "text" } },
  { id: "command-output-default-language", width: 320, direction: "ltr", props: { output: "exit status 1", language: "" } },
  { id: "command-output-unknown-language", width: 320, direction: "ltr", props: { output: "no syntax grammar", language: "unknown-grammar" } },
  {
    id: "command-output-narrow",
    width: 160,
    direction: "ltr",
    props: { output: "assets/images/2026/draft-preview-with-a-long-filename.png", language: "text" },
  },
  {
    id: "command-output-rtl",
    width: 320,
    direction: "rtl",
    props: { output: "اكتمل حفظ المسودة. يمكنك الآن فتح الملف ومراجعة التغييرات قبل المشاركة.", language: "text" },
  },
];
