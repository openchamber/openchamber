export type JsonToolOutputState = { id: string; width: number; direction: "ltr" | "rtl"; renderedOutput: string };

const OBJECT_OUTPUT = JSON.stringify({ id: "ses_4f2a", title: "Fix the sidebar width", messages: 42, archived: false, tags: ["ui", "sidebar"] }, null, 2);
const TEXT_BLOCKS_OUTPUT = JSON.stringify([{ type: "text", text: "Found 3 matching sessions.\nThe newest one is from the release branch." }]);

export const jsonToolOutputStates: readonly JsonToolOutputState[] = [
  { id: "json-tool-output-object", width: 420, direction: "ltr", renderedOutput: OBJECT_OUTPUT },
  { id: "json-tool-output-text-blocks", width: 420, direction: "ltr", renderedOutput: TEXT_BLOCKS_OUTPUT },
  { id: "json-tool-output-narrow", width: 220, direction: "ltr", renderedOutput: OBJECT_OUTPUT },
  { id: "json-tool-output-rtl", width: 420, direction: "rtl", renderedOutput: OBJECT_OUTPUT },
];
