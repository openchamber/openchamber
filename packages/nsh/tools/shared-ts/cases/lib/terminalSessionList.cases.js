import { expect, test } from "bun:test";
import { terminalSessionListSchema, terminalSessionsOn } from "@/lib/terminalSessionList";

test("invalid rows do not hide an exited project action", () => {
  const action = { type: "project-action", actionId: "build", executionId: "run-1" };
  const session = { sessionId: "term-1", cwd: "/repo", status: "exited", purpose: action };
  expect(terminalSessionsOn(terminalSessionListSchema.parse({ sessions: [null, session, { status: "unknown" }] }), "/repo"))
    .toEqual([{ ...session, createdAt: null }]);
});

test("a missing list is an error, while an empty list is authoritative", () => {
  expect(() => terminalSessionListSchema.parse({})).toThrow("Failed to list terminal sessions");
  expect(terminalSessionListSchema.parse({ sessions: [] })).toEqual([]);
});
