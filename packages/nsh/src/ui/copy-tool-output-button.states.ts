export const COPY_TOOL_OUTPUT_FAILURE = "copy-tool-output-button:fail";

export type CopyToolOutputButtonState = { id: string; direction: "ltr" | "rtl"; output: string };

export const copyToolOutputButtonStates: readonly CopyToolOutputButtonState[] = [
  { id: "copy-tool-output-button", direction: "ltr", output: "total 8\ndrwxr-xr-x  4 user  staff  128 Dec 11 10:00 ." },
  { id: "copy-tool-output-button-failing", direction: "ltr", output: COPY_TOOL_OUTPUT_FAILURE },
  { id: "copy-tool-output-button-rtl", direction: "rtl", output: "مخرجات الأداة" },
];
