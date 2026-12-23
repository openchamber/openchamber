import { expect, test } from "nsh/test";

import { applyGlobalSessionStatusEvents, useGlobalSessionStatusStore } from "@/sync/global-session-status";

import { showRunningSubagents } from "../../src/state/session-events-bridge";

const active = () => [...useGlobalSessionStatusStore.getState().activeSessionIds].sort();

test("the chat's early answer marks its subagents running, but not one whose end was already heard", () => {
  showRunningSubagents("/project", ["ses_running"]);
  expect(active()).toEqual(["ses_running"]);

  applyGlobalSessionStatusEvents("/project", [{ type: "session.idle", properties: { sessionID: "ses_ended" } }]);
  showRunningSubagents("/project", ["ses_running", "ses_ended"]);
  expect(active()).toEqual(["ses_running"]);

  applyGlobalSessionStatusEvents("/project", [{ type: "session.idle", properties: { sessionID: "ses_running" } }]);
  showRunningSubagents("/project", ["ses_running"]);
  expect(active()).toEqual([]);
});
