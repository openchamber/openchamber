import { parseOpencodeToolResult } from "@/components/chat/message/parts/opencodeToolResult";
import type { JsonValue } from "@/lib/opencode/model";

type Tool = Parameters<typeof parseOpencodeToolResult>[0];
type Options = { width?: number; direction?: "ltr" | "rtl"; raw?: boolean; quoted?: boolean; end?: string };

function state(name: string, tool: Tool, data: JsonValue, options: Options = {}) {
  const output = JSON.stringify(data);
  const result = parseOpencodeToolResult(tool, options.quoted ? JSON.stringify(output) : output);
  if (!result) throw new Error(`The ${name} fixture does not parse.`);
  return {
    id: `opencode-tool-output-${name}`, width: options.width ?? 420, direction: options.direction ?? "ltr",
    result, output, raw: options.raw ?? true, end: options.end,
  };
}

export type OpencodeToolOutputState = ReturnType<typeof state>;

const due = "2026-11-09T11:30:00";
const end = "2026-11-10T13:05:00";
const schedule = { id: "sch_1", prompt: "Check CI\nSummarize the result.", status: "active", when: { type: "every", every: "30 seconds" } };
const automation = { id: "aut_1", trigger: { type: "event", server: "github", event: "push" }, action: { type: "code", code: "return null" }, status: "active" };
const artifact = { id: "art_1", provider: "Pages", title: "Release notes draft", url: "https://pages.example.com/a/1" };
const resource = { server: "catalog", name: "Guides", uri: "docs://guides", description: "Published guides" };
const template = { server: "catalog", name: "Guide", uriTemplate: "docs://guide/{id}" };
const provider: JsonValue = { id: "opencode-go", name: "OpenCode Go", models: [
  { id: "deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash" }, { id: "muse-spark-1.3" },
] };

export const opencodeToolOutputStates = [
  state("rename", "session_rename", { sessionID: "ses_1", title: "Voice models" }, { quoted: true }),
  state("artifact-create", "artifact_create", artifact),
  state("rtl", "session_move", { sessionID: "ses_1", directory: "/مشاريع/واجهة-المحادثة" }, { direction: "rtl", raw: false }),
  state("narrow", "worktree_create", { directory: "/repo-worktrees/a-worktree-with-a-long-name-that-will-not-fit" }, { width: 200 }),
  state("worktree-remove", "worktree_remove", { directory: "C:\\repo\\old-branch\\", removed: true }),
  state("worktrees", "worktree_list", { worktrees: [{ directory: "/repo", type: "root" }, { directory: "/repo-worktrees/sidebar-rows", type: "worktree" }] }),
  state("worktrees-empty", "worktree_list", { worktrees: [] }),
  state("models", "models", { providers: [provider], total: 12, next: 2 }),
  state("models-last-page", "models", { providers: [{ id: "local", models: [{ id: "local-1" }] }], total: 5, next: null }),
  state("models-unpaged", "models", { providers: [{ id: "custom", models: [{ id: "custom-1" }] }] }),
  state("models-empty", "models", { providers: [] }),
  state("mcp", "list_mcp_resources", { resources: [resource, { server: "catalog", name: "Notes", uri: "docs://notes" }], templates: [template] }),
  state("mcp-resources", "list_mcp_resources", { resources: [resource] }),
  state("mcp-templates", "list_mcp_resources", { resources: [], templates: [template, { ...template, name: "Index", uriTemplate: "docs://index/{id}", description: "Guide indexes" }] }),
  state("mcp-empty", "list_mcp_resources", { resources: [], templates: [] }),
  state("mcp-content", "read_mcp_resource", { server: "catalog", uri: "docs://guides", contents: [
    { type: "text", text: "First line\nSecond line" },
    { type: "blob", blob: "AA==", mimeType: "image/png" },
    { type: "blob", blob: "AA==" },
  ] }),
  state("mcp-content-empty", "read_mcp_resource", { server: "catalog", uri: "docs://empty", contents: [] }),
  state("schedule", "schedule_create", {
    ...schedule, tz: "Europe/Kyiv", nextDueAt: due, endsAt: end, remainingRuns: 0,
    if: { type: "code", code: "return true" }, until: { type: "shell", run: "test -f ci.done" },
  }),
  state("schedule-paused", "schedule_pause", { ...schedule, status: "paused", when: { type: "in", in: "1 hour" }, nextDueAt: due }),
  state("schedule-resumed", "schedule_resume", { ...schedule, when: { type: "at", at: due }, nextDueAt: due }),
  state("schedule-done", "schedule_create", { ...schedule, status: "done", when: { type: "cron", cron: "0 9 * * 1-5" } }),
  state("schedule-invalid-dates", "schedule_create", { ...schedule, nextDueAt: "invalid", endsAt: "invalid" }),
  state("schedule-list", "schedule_list", { schedules: [
    { ...schedule, name: "CI follow-up", if: { type: "code", code: "return true" } },
    { ...schedule, id: "sch_2", status: "paused", until: { type: "shell", run: "test -f full" } },
    { ...schedule, id: "sch_3", status: "done" },
  ] }),
  state("schedule-list-empty", "schedule_list", { schedules: [] }),
  state("schedule-delete", "schedule_delete", { id: schedule.id }),
  state("automation", "automation_create", { ...automation, tz: "Europe/Kyiv", nextDueAt: due, expires: end }),
  state("automation-shell", "automation_pause", {
    ...automation, status: "paused", trigger: { type: "cron", cron: "0 9 * * 1-5" }, nextDueAt: due,
    action: { type: "shell", command: "bun run check:changed -- --fast" },
  }),
  state("automation-subagent", "automation_resume", {
    ...automation, trigger: { type: "at", at: due }, tz: "Europe/Kyiv",
    action: { type: "prompt", prompt: "Review new changes.", to: { session: "ses_ignored", subagent: "reviewer" } },
  }),
  state("automation-session", "automation_create", {
    ...automation, status: "done", trigger: { type: "every", every: "1 hour" }, action: { type: "prompt", prompt: "Summarize changes.", to: { session: "ses_ci" } },
  }),
  state("automation-prompt", "automation_create", { ...automation, action: { type: "prompt", prompt: "Check the report." } }),
  state("automation-list", "automation_list", { automations: [
    { ...automation, name: "CI" },
    { ...automation, id: "aut_invalid" },
    { ...automation, id: "aut_2", status: "paused", action: { type: "shell", command: "git status\n" } },
    { ...automation, id: "aut_3", status: "done", action: { type: "prompt", prompt: "Check CI\nReport" } },
  ] }),
  state("automation-list-empty", "automation_list", { automations: [] }),
  state("automation-delete", "automation_delete", { id: automation.id }),
  state("artifact-update", "artifact_update", { id: artifact.id, url: artifact.url, title: "Updated notes" }),
  state("artifact", "artifact_read", { info: artifact, files: { "index.html": "", "notes.md": "" } }),
  state("artifact-empty", "artifact_read", { info: { ...artifact, title: "Empty artifact" }, files: {} }),
  state("artifact-delete", "artifact_delete", { id: artifact.id }),
];
