import { expect, test } from "nsh/test";

import { opencodeClient } from "@/lib/opencode/client";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { applyGlobalSessionStatusEvents, useGlobalSessionStatusStore } from "@/sync/global-session-status";

import { reconcileActiveSessions, showRunningSubagents } from "../../src/state/session-events-bridge";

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

const session = (id: string, parentID?: string) => ({
  id, title: id, projectID: "project", directory: "/project", cost: 0, ...(parentID && { parentID }),
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
});

const serverAnswers = async (
  answers: Pick<typeof opencodeClient, "getActiveSessionStatuses" | "getSessionUnscoped">, run: () => Promise<void>,
) => {
  const { getActiveSessionStatuses, getSessionUnscoped } = opencodeClient;
  Object.assign(opencodeClient, answers);
  try {
    await run();
  } finally {
    Object.assign(opencodeClient, { getActiveSessionStatuses, getSessionUnscoped });
  }
};

const held = (id: string) => useGlobalSessionsStore.getState().entityById.get(id);

test("a running subagent the session list does not hold yet is read from the server and marked running", async () => {
  await serverAnswers({
    getActiveSessionStatuses: async () => ({ ses_child: { type: "busy" }, ses_root: { type: "busy" }, ses_gone: { type: "busy" } }),
    getSessionUnscoped: async (id) => {
      if (id === "ses_gone") throw new Error("not found");
      return id === "ses_child" ? session(id, "ses_parent") : session(id);
    },
  }, () => reconcileActiveSessions(() => null));
  expect(active()).toEqual(["ses_child"]);
  expect(held("ses_child")?.parentID).toBe("ses_parent");
  expect(held("ses_root")).toBeUndefined();
});

test("a subagent the chat marked running during the read still gets its record", async () => {
  await serverAnswers({
    getActiveSessionStatuses: async () => {
      showRunningSubagents("/project", ["ses_marked"]);
      return { ses_child: { type: "busy" }, ses_marked: { type: "busy" } };
    },
    getSessionUnscoped: async (id) => session(id, "ses_parent"),
  }, () => reconcileActiveSessions(() => null));
  expect(held("ses_marked")?.parentID).toBe("ses_parent");
});

test("a slow read does not show a subagent that a later active list no longer names", async () => {
  const slow = Promise.withResolvers<void>();
  const lists = [{ ses_late: { type: "busy" as const } }, {}];
  await serverAnswers({
    getActiveSessionStatuses: async () => lists.shift() ?? {},
    getSessionUnscoped: async (id) => {
      await slow.promise;
      return session(id, "ses_parent");
    },
  }, async () => {
    const first = reconcileActiveSessions(() => null);
    while (lists.length > 1) await Promise.resolve();
    await reconcileActiveSessions(() => null);
    slow.resolve();
    await first;
  });
  expect(active()).not.toContain("ses_late");
  expect(held("ses_late")).toBeUndefined();
});
