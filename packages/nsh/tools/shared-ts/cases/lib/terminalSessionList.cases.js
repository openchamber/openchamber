import { expect, test } from "bun:test";
import { parseTerminalSessionList } from "@/lib/terminalSessionList";

test("invalid rows do not hide an exited project action", () => {
  const action = { type: "project-action", actionId: "build", executionId: "run-1" };
  const session = { sessionId: "term-1", cwd: "/repo", status: "exited", purpose: action };
  expect(parseTerminalSessionList({ sessions: [null, session, { status: "unknown" }] }, "/repo"))
    .toEqual([{ ...session, createdAt: null }]);
});

test("a missing list is an error, while an empty list is authoritative", () => {
  expect(() => parseTerminalSessionList({}, "/repo")).toThrow("Failed to list terminal sessions");
  expect(parseTerminalSessionList({ sessions: [] }, "/repo")).toEqual([]);
});
