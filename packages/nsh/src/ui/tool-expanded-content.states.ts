import type { GuestToolRule } from "@/lib/guests/tool-presentation";
import type { Metadata, ToolInput, ToolPart, ToolState } from "@/lib/opencode/model";
import type { ToolExpandedContentData } from "./tool-expanded-content";

export const toolDirectory = "/workspace/demo";
export const demoPatch = "diff --git a/src/app.ts b/src/app.ts\n--- a/src/app.ts\n+++ b/src/app.ts\n@@ -7,1 +7,1 @@\n-const version = 1;\n+const version = 2;";
const addPatch = "--- /dev/null\n+++ b/new.ts\n@@ -0,0 +1,1 @@\n+export const done = true;";
export const patchEntry = { id: "fallback-0", title: "src/app.ts", patch: demoPatch, renderMode: "diff", firstChangedLine: 7 } as const;
const plainPatch = "*** Begin Patch\n*** Update File: src/app.ts\n@@\n-const version = 1;\n+const version = 2;\n*** End Patch";
const filePath = `${toolDirectory}/src/app.ts`;

const complete = (input: ToolInput, output: string, metadata?: Metadata): ToolState => ({
  status: "completed", input, output, metadata, time: { start: 1, end: 2 },
});
const running = (input: ToolInput, metadata?: Metadata): ToolState => ({
  status: "running", input, metadata, time: { start: 1 },
});
const failed = (input: ToolInput, error: string): ToolState => ({
  status: "error", input, error, time: { start: 1, end: 2 },
});
const envelope = (action: string, data: Metadata) => JSON.stringify({ schemaVersion: 1, ok: true, action, data });

export type ToolExpandedState = {
  id: string;
  part: ToolPart;
  width: number;
  direction: "ltr" | "rtl";
  data?: ToolExpandedContentData;
  presentation: GuestToolRule | null;
  header?: boolean;
  collapsed?: boolean;
};

const card = (id: string, tool: string, state: ToolState, options: Partial<Omit<ToolExpandedState, "id" | "part">> = {}): ToolExpandedState => ({
  id,
  part: { id, type: "tool", sessionID: "ses_demo", messageID: "msg_demo", callID: `call_${id}`, tool, state },
  width: 360,
  direction: "ltr",
  presentation: null,
  ...options,
});

const questionInput = {
  questions: [
    { header: "Release", question: "**Which** track?", options: [{ label: "Stable", description: "Regular release" }, { label: "Canary", description: "Preview" }] },
    { header: "", question: "Any remarks?", options: [] },
  ],
};
const pendingQuestions = {
  questions: [
    { header: "Release", question: "**Which** track?", options: [{ label: "Stable" }, { label: "Canary" }] },
    { header: "", question: "Any remarks?", options: [] },
  ],
};
const guestRule = {
  guestId: "fixture",
  match: "fixture_lookup",
  prefix: "fixture_lookup",
  wildcard: false,
  linkSettings: {},
  output: "code",
  language: "text",
  inputCode: { field: "request", language: "json" },
  hideInputPreview: true,
} satisfies GuestToolRule;
const searchOutput = "## [Shared notes](https://example.org/notes)\nPublished: 2020-01-01\nGuide to saved plans";

export const toolExpandedContentStates: readonly ToolExpandedState[] = [
  card("tool-question-pending", "question", running(questionInput), { data: pendingQuestions }),
  card("tool-question-answer", "question", complete(questionInput, 'User has answered your questions: "Any remarks?"="A stale value". You can now continue.', { answers: [["Stable"], ["A note with \"quotes\", kept."]] }), {
    data: { answers: [{ question: "**Which** track?", answer: "Stable" }, { question: "Any remarks?", answer: 'A note with "quotes", kept.' }] },
  }),
  card("tool-question-error", "question", failed(questionInput, "The question timed out")),
  card("tool-question-empty", "question", running({})),
  card("tool-question-rtl", "question", running({ questions: [{ header: "النشر", question: "اختر مسار الإصدار", options: [{ label: "مستقر" }] }] }), {
    direction: "rtl",
    width: 200,
    data: { questions: [{ header: "النشر", question: "اختر مسار الإصدار", options: [{ label: "مستقر" }] }] },
  }),
  card("tool-shell-running", "bash", running({ command: "printf 'build log'" }, { output: "Building the package…" }), { data: { streamedOutput: "Building the package…" } }),
  card("tool-shell-done", "bash", complete({ command: "printf 'build log'" }, "0%\r100%\nBuild completed"), { data: { output: "100%\nBuild completed" } }),
  card("tool-shell-error", "bash", failed({ command: "check-build" }, "Could not start check-build")),
  card("tool-no-output", "read", complete({}, "")),
  card("tool-input-content", "fixture_lookup", complete({ content: "Retain this literal input." }, "A plain result"), { width: 200 }),
  card("tool-guest-override", "fixture_lookup", complete({ request: '{"build":"preview"}' }, '{"status":"ready"}'), { presentation: guestRule }),
  card("tool-guest-no-output", "fixture_lookup", complete({ request: '{"build":"preview"}' }, ""), { presentation: guestRule }),
  card("tool-subagent", "subagent", complete({ description: "Review", prompt: "Read the plan" }, "<task>\n<task_result>**Readiness report**</task_result>\n</task>"), {
    data: { subagentText: "**Readiness report**" },
  }),
  card("tool-diff", "edit", complete({ filePath }, "File updated", { diff: demoPatch }), { data: { diffs: [patchEntry] } }),
  card("tool-diff-header", "edit", complete({ filePath }, "File updated", { diff: demoPatch }), { data: { diffs: [patchEntry] }, header: true }),
  card("tool-diff-header-collapsed", "edit", complete({ filePath }, "File updated", { diff: demoPatch }), { data: { diffs: [patchEntry] }, header: true, collapsed: true }),
  card("tool-diff-plain", "apply_patch", complete({}, "Patch applied", { diff: plainPatch }), {
    data: { diffs: [{ id: "fallback-0", title: "Diff", patch: plainPatch, renderMode: "text" }] },
  }),
  card("tool-write-diagnostics", "write", complete({ filePath, content: "const version = 2;" }, "Saved", {
    diagnostics: {
      [filePath]: Array.from({ length: 6 }, (_, index) => ({
        message: `Missing type ${index + 1}`, severity: 1, range: { start: { line: 6 + index, character: 1 } },
      })),
    },
  }), { data: {
    diagnostics: {
      displayPath: "src/app.ts",
      diagnostics: Array.from({ length: 5 }, (_, index) => ({ message: `Missing type ${index + 1}`, line: 7 + index, character: 2 })),
      remaining: 1,
    },
    writePreview: "--- /dev/null\n+++ b/src/app.ts\n@@ -0,0 +1 @@\n+const version = 2;",
  } }),
  card("tool-write-preview", "write", complete({ filePath: "new.ts", content: "export const done = true;" }, "Wrote new.ts"), { data: { writePreview: addPatch } }),
  card("tool-write-reported", "write", complete({ filePath, content: "const version = 2;" }, "Saved", { diff: demoPatch }), { data: { diffs: [patchEntry], writePreview: addPatch } }),
  card("tool-todos", "todowrite", complete({ todos: [{ content: "Read the plan", status: "completed" }, { content: "Update the draft", status: "in_progress" }, { content: "Send it", status: "pending" }, { content: "Open old draft", status: "cancelled" }] }, "Todo list updated")),
  card("tool-todos-empty", "todowrite", complete({ todos: [] }, "Todo list is empty")),
  card("tool-search", "websearch", complete({ query: "shared notes" }, searchOutput, { provider: "exa" }), {
    data: { webSearchOutput: { kind: "results", results: [{ url: "https://example.org/notes", host: "example.org", title: "Shared notes", published: "2020-01-01", snippet: "Guide to saved plans" }] }, webSearchProvider: "exa" },
  }),
  card("tool-search-empty", "websearch", complete({ query: "shared notes" }, "No search results found."), { data: { webSearchOutput: { kind: "empty" } } }),
  card("tool-opencode", "opencode.session_rename", complete({ title: "Release notes" }, JSON.stringify({ sessionID: "ses_demo", title: "Release notes" }), { toolCalls: [{ tool: "opencode.session_rename", status: "completed" }] })),
  card("tool-openchamber", "openchamber", complete({ action: "session.list" }, envelope("session.list", { sessions: [] }))),
  card("tool-lead", "openchamber", complete({ action: "lead.brief" }, envelope("lead.brief", { brief: "# Release", limit: 12000, empty: false }))),
  card("tool-openchamber-error", "openchamber", complete({ action: "session.link" }, JSON.stringify({ schemaVersion: 1, ok: false, action: "session.link", error: { message: "The link must name a change or issue." } }))),
  card("tool-secret-file", "openchamber", complete({ action: "secret.request" }, envelope("secret.request", { answer: { status: "saved", file: "/workspace/demo/.env.example" } }))),
  card("tool-secret-empty", "openchamber", complete({ action: "secret.run" }, envelope("secret.run", { answer: { answered: false } }))),
  card("tool-secret-output", "openchamber", complete({ action: "secret.run" }, envelope("secret.run", { answer: { answered: false }, stdout: "Command output" }))),
  card("tool-execute", "execute", complete({ code: "return 42;" }, "42", { toolCalls: [
    { tool: "fixture.find", status: "completed", input: { name: "plan" } },
    { tool: "fixture.read", status: "running" },
    { tool: "fixture.next", status: "error" },
  ], truncated: true, outputPath: "/workspace/demo/result.txt" })),
  card("tool-execute-empty", "execute", complete({}, "", { truncated: true })),
  card("tool-attachment", "read", {
    status: "completed", input: {}, output: "", time: { start: 1, end: 2 },
    attachments: [{ type: "file", id: "file-demo", sessionID: "ses_demo", messageID: "msg_demo", mime: "text/plain", filename: "summary.txt", url: "data:text/plain,summary" }],
  }),
];
