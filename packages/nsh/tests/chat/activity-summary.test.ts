import { expect, test } from "nsh/test";
import type { PartShell } from "openchamber-native";

import { activityLabels, foldTitle, summarizeActivity, type ToolStates } from "../../src/chat/activity-summary";

// Each case is the turn packages/ui's activityDescription is fed in its own tests: the same tools, the
// same metadata, the same text the fold and group lines show.

const tool = (id: string, name: string, status = "completed"): PartShell => ({
  id, messageId: "msg_1", kind: "tool", tool: name, status, additions: 0, deletions: 0, hasDiff: false, size: 0, live: false,
});

const statesOf = (states: Record<string, { input?: unknown; metadata?: unknown }>): ToolStates =>
  (partId) => (states[partId] ? JSON.stringify(states[partId]) : null);

const none: ToolStates = () => null;

const patchOf = (added: number, removed: number) =>
  [`@@ -1,${removed} +1,${added} @@`, ...Array.from({ length: removed }, () => "-old"), ...Array.from({ length: added }, () => "+new")].join("\n");

test("labels follow React's order and plurals: commands, subagents, explored, web", () => {
  const parts = [tool("a", "shell"), tool("b", "bash"), tool("c", "subagent"), tool("d", "read"), tool("e", "websearch")];
  expect(activityLabels(summarizeActivity(parts, none))).toEqual(["Ran 2 commands", "Used 1 subagent", "Explored codebase", "Searched the web"]);
  expect(activityLabels(summarizeActivity([tool("a", "shell")], none))).toEqual(["Ran 1 command"]);
});

test("skill is exploration, not a command", () => {
  expect(activityLabels(summarizeActivity([tool("a", "skill")], none))).toEqual(["Explored codebase"]);
});

test("tools React leaves uncounted name no work, and alone they read as steps", () => {
  const uncounted = ["todowrite", "question", "todoread", "plan_enter", "plan_exit", "session_rename", "session_move", "models",
    "openchamber_memory", "openchamber_knowledge", "openchamber_usage", "openchamber_notify"];
  const parts = uncounted.map((name, at) => tool(`u${at}`, name));
  const summary = summarizeActivity([...parts, tool("s", "shell")], none);
  expect(summary.commands).toBe(1);
  expect(activityLabels(summary)).toEqual(["Ran 1 command"]);
  expect(activityLabels(summarizeActivity([tool("t", "todowrite")], none))).toEqual(["1 step"]);
  expect(activityLabels(summarizeActivity([tool("t", "todowrite"), tool("q", "question")], none))).toEqual(["2 steps"]);
});

test("an execute whose script calls are all uncounted is not a command; one with a counted call is", () => {
  const quiet = statesOf({ x: { metadata: { toolCalls: [{ tool: "todowrite" }, { tool: "openchamber_memory" }] } } });
  expect(summarizeActivity([tool("x", "execute")], quiet).commands).toBe(0);
  const loud = statesOf({ x: { metadata: { toolCalls: [{ tool: "todowrite" }, { tool: "shell" }] } } });
  expect(summarizeActivity([tool("x", "execute")], loud).commands).toBe(1);
});

test("two edits of one file are one changed file, with their lines summed", () => {
  const states = statesOf({
    a: { input: { filePath: "src/api/retry.ts" }, metadata: { filediff: { patch: patchOf(9, 1) } } },
    b: { input: { filePath: "src/api/retry.ts" }, metadata: { filediff: { patch: patchOf(3, 1) } } },
  });
  const summary = summarizeActivity([tool("a", "edit"), tool("b", "edit")], states);
  expect(summary).toMatchObject({ files: 1, additions: 12, deletions: 2, countsComplete: true });
});

test("a patch counts each file it lists", () => {
  const states = statesOf({
    p: { metadata: { files: [
      { file: "src/a.ts", patch: patchOf(2, 1) },
      { file: "src/b.ts", patch: patchOf(1, 0) },
      { file: "src/c.ts", additions: 4, deletions: 2 },
    ] } },
  });
  expect(summarizeActivity([tool("p", "patch")], states)).toMatchObject({ files: 3, additions: 7, deletions: 3, countsComplete: true });
});

test("a rename folds into its new path: an edit then a move of the same file is one file", () => {
  const states = statesOf({
    e: { input: { filePath: "src/old.ts" }, metadata: { filediff: { patch: patchOf(2, 0) } } },
    m: { metadata: { files: [{ file: "src/old.ts", movePath: "src/new.ts", patch: patchOf(1, 1) }] } },
  });
  expect(summarizeActivity([tool("e", "edit"), tool("m", "patch")], states)).toMatchObject({ files: 1, additions: 3, deletions: 1 });
});

test("a file without a path or without known lines leaves the counts incomplete, so they are withheld", () => {
  const nameless = statesOf({ p: { metadata: { files: [{ patch: patchOf(1, 0) }] } } });
  expect(summarizeActivity([tool("p", "patch")], nameless).countsComplete).toBe(false);
  const unstatted = statesOf({ p: { metadata: { files: [{ file: "src/a.ts" }, { file: "src/b.ts" }] } } });
  expect(summarizeActivity([tool("p", "patch")], unstatted)).toMatchObject({ files: 2, countsComplete: false });
  const dropped = statesOf({ p: { metadata: { files: [{ file: "src/a.ts", patch: patchOf(1, 0) }, null] } } });
  expect(summarizeActivity([tool("p", "patch")], dropped).countsComplete).toBe(false);
});

test("a file tool still running counts its file and holds the counts back", () => {
  const states = statesOf({
    a: { input: { filePath: "src/a.ts" }, metadata: { filediff: { patch: patchOf(1, 0) } } },
    b: { input: { filePath: "src/b.ts" } },
  });
  expect(summarizeActivity([tool("a", "edit"), tool("b", "edit", "running")], states)).toMatchObject({ files: 2, countsComplete: false });
});

test("no fallback to the call: a patch with no paths and no metadata changes no file", () => {
  expect(summarizeActivity([tool("p", "patch")], none).files).toBe(0);
});

test("the fold title: Working… while live, Thinking when no tool names the work, Worked once it does", () => {
  expect(foldTitle(summarizeActivity([tool("a", "shell", "running")], none), true)).toBe("working");
  expect(foldTitle(summarizeActivity([], none), false)).toBe("thinking");
  expect(foldTitle(summarizeActivity([tool("a", "shell")], none), false)).toBe("worked");
});
