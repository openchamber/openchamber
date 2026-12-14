export const toolBoundaryId = "tool-part-error-boundary";
export const toolBoundaryAdvance = "tool-part-error-boundary:next";

export const toolBoundaryPeer = {
  tool: "read",
  message: "README.md could not be opened",
} as const;

export const toolBoundaryStates = [
  { id: "healthy", resetKey: 0, error: null, output: "src/index.ts" },
  { id: "failed-with-message", resetKey: 0, error: "Command output is unavailable", output: "" },
  { id: "same-key-healthy-child", resetKey: 0, error: null, output: "src/main.ts" },
  { id: "reset-recovered", resetKey: 1, error: null, output: "src/main.ts" },
  { id: "healthy-update", resetKey: 2, error: null, output: "src/app.ts" },
  { id: "failed-without-message", resetKey: 2, error: "", output: "" },
] as const;
