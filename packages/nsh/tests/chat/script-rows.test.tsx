import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";
import type { MessageShell, PartShell } from "openchamber-native";

import type { CallState } from "../../src/chat/activity-summary";
import { reuseRows, splitTurns, turnRows, type Row } from "../../src/chat/rows";

const opened = async (row: string, height = 1600) => {
  const app = await open("../../App.tsx", { platform: "macos", width: 1280, height, host: { params: { fixtures: "tests/fixtures/script-calls" } } });
  await app.waitUntil(() => app.texts().includes("Finished."), { timeout: 5000 });
  if (!app.texts().includes(row)) await app.press("text:Worked · >> nth=0");
  await app.waitUntil(() => app.texts().includes(row));
  await app.press(`text:${row}`);
  return app;
};
const shows = (app: App, text: string) => app.texts().some((shown) => shown.includes(text));
const until = (app: App, met: () => boolean) => app.waitUntil(met, { timeout: 5000 });

test("an open script lists its first calls and every failed one, and gives the rest, the result and the code on request", async () => {
  const app = await opened("Actions");
  await until(app, () => shows(app, "echo step 8") && shows(app, "echo step 10") && app.texts().includes("Script result"));
  expect(shows(app, "echo step 9")).toBe(false);
  expect(shows(app, "echo step 10")).toBe(true);
  expect(app.texts()).toContain("Failed");
  expect(shows(app, "all done")).toBe(false);

  await app.press("text:Script result");
  await until(app, () => shows(app, "all done"));
  await app.press("text:Script code");
  await until(app, () => shows(app, "for (const n of steps)") && !app.texts().includes("all done"));

  await app.press("text:+2 more");
  await until(app, () => shows(app, "echo step 9") && shows(app, "echo step 11"));
});

test("a script that only wrote to another session shows that session and the message", async () => {
  const app = await opened("OpenChamber");
  await until(app, () => shows(app, "Retry work"));
  expect(shows(app, "Check the retry limit")).toBe(true);
});

test("a script opens and lists each call as it is made, and closes when it ends", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 1280, height: 1600, host: { params: { fixtures: "tests/fixtures/script-calls-live" } } });
  await until(app, () => shows(app, "The steps are ready."));
  await app.type("id:composer-input", "Run the steps");
  await app.press("id:send");
  await until(app, () => shows(app, "echo step 2") && app.texts().includes("Running"));
  expect(shows(app, "echo step 3")).toBe(false);
  await until(app, () => shows(app, "echo step 3") && app.texts().includes("Failed"));
  await until(app, () => shows(app, "Shell ×3") && !shows(app, "echo step 3"));
});

const text: PartShell = { id: "text", messageId: "a1", kind: "text", additions: 0, deletions: 0, hasDiff: false, size: 0, live: false };
const calls = (count: number) => JSON.stringify({ input: { code: "x" }, metadata: { toolCalls: Array.from({ length: count }, (_, i) => ({ tool: "shell", status: "completed", input: { command: `echo ${i}` } })) } });

const scriptRow = (status: PartShell["status"], state: string, expansion: { open: Set<string>; closed?: Set<string> }) => {
  const messages: MessageShell[] = [
    { id: "u1", role: "user", created: 0, parts: [{ ...text, id: "ask", messageId: "u1" }] },
    { id: "a1", role: "assistant", created: 1, agent: "build", parts: [{ ...text, id: "script", kind: "tool", tool: "execute", status, started: 1 }] },
  ];
  const all = { ...expansion, open: new Set([...expansion.open, "fold:u1"]) };
  const row = splitTurns(messages).flatMap((turn) => turnRows(turn, all, status === "running", () => state))
    .find((one): one is Extract<Row, { kind: "tool" }> => one.kind === "tool");
  if (!row) throw new Error("no script row");
  return row;
};

test("a script opens by itself while it runs several calls, unless the reader closed it", () => {
  const isOpen = (status: PartShell["status"], count: number, open: string[] = [], closed: string[] = []) =>
    scriptRow(status, calls(count), { open: new Set(open), closed: new Set(closed) }).open;
  expect(isOpen("running", 2)).toBe(true);
  expect(isOpen("running", 1)).toBe(false);
  expect(isOpen("running", 2, [], ["x:script"])).toBe(false);
  expect(isOpen("completed", 2)).toBe(false);
  expect(isOpen("completed", 2, ["x:script"])).toBe(true);
});

test("a running script's row is drawn again when one of its calls changes, and kept when nothing did", () => {
  const before = scriptRow("running", calls(2), { open: new Set() });
  const same = scriptRow("running", calls(2), { open: new Set() });
  const failed = scriptRow("running", calls(2).replace("completed", "error"), { open: new Set() });
  expect(reuseRows([before], [same])[0]).toBe(before);
  expect(reuseRows([before], [failed])[0]).toBe(failed);
});

const workflowRow = (tool: string, state: CallState, output?: string) => {
  const messages: MessageShell[] = [
    { id: "u1", role: "user", created: 0, parts: [{ ...text, id: "ask", messageId: "u1" }] },
    { id: "a1", role: "assistant", created: 1, agent: "build", parts: ["read-1", "read-2"].map((id): PartShell => ({ ...text, id, kind: "tool", tool: "read", status: "completed", started: 1, ended: 2 })) },
    { id: "a2", role: "assistant", created: 2, agent: "build", parts: [{ ...text, id: "command", messageId: "a2", kind: "tool", tool: "shell", status: "completed", started: 1, ended: 2 }, { ...text, id: "proposal", messageId: "a2", kind: "tool", tool, status: "completed", started: 1, ended: 2 }] },
    { id: "a3", role: "assistant", created: 3, agent: "build", finish: "stop", completed: 4, parts: [{ ...text, id: "answer", messageId: "a3", preview: "Done", hasVisibleText: true }] },
  ];
  const states = Object.assign((id: string) => id === "proposal" ? JSON.stringify(state) : null, { output: (id: string) => id === "proposal" ? output : undefined });
  const rows = splitTurns(messages).flatMap((turn) => turnRows(turn, { open: new Set() }, false, states));
  const row = rows.find((one): one is Extract<Row, { kind: "tool" }> => one.kind === "tool" && one.partId === "proposal");
  return { cards: row?.workflows, commands: rows.flatMap((one) => one.kind === "fold" ? [one.summary.commands] : []) };
};
const proposal = { tool: "openchamber_workflow", status: "completed", input: { action: "workflow.run" }, metadata: { openchamberCallID: "one", openchamber: { ok: true, action: "workflow.run", runId: "run-1" } } };

test("a call that proposed a workflow stays in the folded turn, uncounted, and names the run its card shows", () => {
  const result = JSON.stringify({ ok: true, action: "workflow.run", data: { runId: "run-1" } });
  const shown = (replacesRow: boolean) => ({ cards: { runIds: ["run-1"], replacesRow }, commands: [1] });
  expect(workflowRow("openchamber_workflow", { input: { action: "workflow.run" } }, result)).toEqual(shown(true));
  expect(workflowRow("execute", { input: { code: "x" }, metadata: { toolCalls: [proposal] } })).toEqual(shown(true));
  expect(workflowRow("execute", { input: { code: "x" }, metadata: { toolCalls: [{ tool: "read", status: "completed" }, proposal] } })).toEqual(shown(false));
  const list = JSON.stringify({ ok: true, action: "workflow.list", data: { runs: [] } });
  expect(workflowRow("openchamber_workflow", { input: { action: "workflow.list" } }, list)).toEqual({ cards: undefined, commands: [2] });
});

test("a call's row names the reply it belongs to, which the server asks for before it gives a picture of the call", () => {
  expect(scriptRow("completed", calls(1), { open: new Set(["x:script"]) }).messageId).toBe("a1");
});
