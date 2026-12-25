import { expect, test } from "nsh/test";
import type { MessageShell, PartShell } from "openchamber-native";

import { splitTurns, toolPart, turnRows } from "../../src/chat/rows";

const part = (id: string, fields: Partial<PartShell>): PartShell => ({
  id, messageId: "a1", kind: "tool", tool: null, status: null, target: null, size: 0, additions: 0, deletions: 0,
  hasDiff: false, hasUiBlock: false, preview: null, live: false, started: 1, ended: null, ...fields,
});
const message = (id: string, role: "user" | "assistant", parts: PartShell[]): MessageShell => ({
  id, role, created: 0, completed: null, modelId: "m", agent: "build", finish: null, error: null, parts,
});
const edited = (added: number) => JSON.stringify({
  input: { path: "/p/a.ts" }, metadata: { files: [{ file: "/p/a.ts", additions: added, deletions: 0, status: "modified" }] },
});

test("a call keeps what was read from it only until its state changes", () => {
  let state = edited(1);
  const call = part("edit", { tool: "edit", status: "completed", ended: 2 });
  const [turn] = splitTurns([
    message("u1", "user", [part("u1:text", { messageId: "u1", kind: "text", hasVisibleText: true })]),
    message("a1", "assistant", [call]),
  ]);
  const drawn = () => {
    const rows = turnRows(turn, { open: new Set() }, true, () => state);
    const group = rows.find((row) => row.kind === "group");
    const row = rows.find((item) => item.kind === "tool");
    return [group?.kind === "group" && group.summary.additions, row?.kind === "tool" && row.counts?.added];
  };

  expect(drawn()).toEqual([1, 1]);
  const kept = toolPart(call, () => state);
  expect(toolPart(call, () => state)).toBe(kept);

  state = edited(7);
  expect(drawn()).toEqual([7, 7]);
  expect(toolPart(call, () => state)).not.toBe(kept);
  expect(toolPart({ ...call, status: "error" }, () => state).state.status).toBe("error");

  // The whole chat is read at each change of a reply, so a settled turn keeps its calls too.
  const beforeSettling = toolPart(call, () => state);
  turnRows(turn, { open: new Set() }, false, () => state);
  expect(toolPart(call, () => state)).toBe(beforeSettling);
});
