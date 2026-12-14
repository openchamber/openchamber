import type { InstalledGuest } from "@/lib/guests/types";
import type { Metadata, ToolInput, ToolPart, ToolState } from "@/lib/opencode/model";

export const toolFixtureDirectory = "/workspace";
export const toolFixtureGuest: InstalledGuest = {
  id: "fixture-tracker", name: "Tracker", icon: "window", capabilities: { requested: [], granted: [] },
  tools: [{ match: "mcp.fixture.issue", title: "Issue {{input.id}}", subtitle: "{{output.title}}" }],
};

const time = { start: 1000, end: 3400 };
const completed = (input: ToolInput, metadata?: Metadata, output = "Preview result"): ToolState => ({ status: "completed", input, output, time, metadata });
const sample = (id: string, tool: string, state: ToolState): ToolPart => ({
  id, sessionID: "fixture-tool-session", messageID: "fixture-tool-message", type: "tool", callID: id, tool, state,
});
export const toolPatchFiles = [
  { file: "/workspace/src/added.ts", type: "add", additions: 2, deletions: 0 },
  { file: "/workspace/src/removed.ts", type: "delete", additions: 0, deletions: 3 },
];

export const toolRowParts = {
  shell: sample("shell", "bash", completed({ command: "printf '%s\\n' preview" }, undefined, "Preview result")),
  background: sample("background", "bash", { status: "pending", input: { command: "printf '%s\\n' running" }, raw: "" }),
  stopped: sample("stopped", "bash", completed({ command: "printf '%s\\n' stopped" })),
  error: sample("error", "bash", { status: "error", input: { command: "printf '%s\\n' test" }, error: "Could not read the input", time }),
  read: sample("read", "read", completed({ filePath: "/workspace/src/components/long-example-name.ts" })),
  edit: sample("edit", "edit", completed({ filePath: "/workspace/src/change.ts" }, { diff: "@@ -1 +1 @@\n-before\n+after" })),
  write: sample("write", "write", completed({ filePath: "/workspace/src/new.ts", content: "first\nsecond" })),
  patch: sample("patch", "apply_patch", completed({}, { files: toolPatchFiles })),
  task: sample("task", "task", { status: "pending", input: { description: "Inspect the release checklist", subagent_type: "explore" }, raw: "" }),
  guest: sample("guest", "mcp.fixture.issue", completed({ id: "DEMO-4", description: "Read an issue" }, undefined, '{"title":"Review release notes"}')),
  empty: sample("empty", "example_tool", completed({})),
  missing: sample("missing", "read", completed({ filePath: "/workspace/src/missing.ts" }, { openchamberContentShell: { chars: 42 } }, "")),
};

export const toolRowStates = [
  { id: "tool-shell", key: "shell", width: 540, dir: "ltr" },
  { id: "tool-background", key: "background", width: 540, dir: "ltr" },
  { id: "tool-stopped", key: "stopped", width: 540, dir: "ltr" },
  { id: "tool-error", key: "error", width: 390, dir: "ltr" },
  { id: "tool-read", key: "read", width: 290, dir: "rtl" },
  { id: "tool-edit", key: "edit", width: 420, dir: "ltr" },
  { id: "tool-write", key: "write", width: 420, dir: "ltr" },
  { id: "tool-patch", key: "patch", width: 360, dir: "ltr" },
  { id: "tool-task", key: "task", width: 420, dir: "ltr" },
  { id: "tool-guest", key: "guest", width: 420, dir: "ltr" },
  { id: "tool-empty", key: "empty", width: 420, dir: "ltr" },
  { id: "tool-missing", key: "missing", width: 420, dir: "ltr" },
] as const;
