import { expect, test } from "nsh/test";

import { opencodeClient } from "@/lib/opencode/client";
import type { HostSessionStatusSnapshot } from "@/lib/opencode/session-status";
import { applyGlobalBlockingRequestEvents, useGlobalBlockingRequestsStore } from "@/sync/global-blocking-requests";

import { seedUnlistedSessionRequests } from "../../src/state/session-request-seed";

const session = (id: string, parentID?: string) => ({
  id, title: id, projectID: "project", directory: "/project", cost: 0, ...(parentID && { parentID }),
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
});
const permission = (sessionID: string, id: string) => ({ id, sessionID, action: "shell", resources: ["git status"] });
const snapshot = (pending: NonNullable<HostSessionStatusSnapshot["pending"]>): HostSessionStatusSnapshot => ({ sessions: {}, serverTime: 1, complete: true, pending });
const waiting = (id: string) => useGlobalBlockingRequestsStore.getState().bySession.get(id)?.permissions.map((request) => request.id) ?? [];

const withSessions = async (getSessionUnscoped: typeof opencodeClient.getSessionUnscoped, run: () => Promise<void>) => {
  const original = opencodeClient.getSessionUnscoped;
  Object.assign(opencodeClient, { getSessionUnscoped });
  try {
    await run();
  } finally {
    Object.assign(opencodeClient, { getSessionUnscoped: original });
  }
};

test("a subagent the session list does not hold waits as the host says, and its parent is known", async () => {
  const parents: string[] = [];
  await withSessions(async (id) => {
    if (id === "ses_gone") throw new Error("not found");
    return session(id, "ses_parent");
  }, () => seedUnlistedSessionRequests(snapshot({
    ses_child: { permissions: [permission("ses_child", "per_1")], forms: [], pages: [] },
    ses_gone: { permissions: [permission("ses_gone", "per_2")], forms: [], pages: [] },
  }), (id, parent) => parents.push(`${id} ${parent}`)));
  expect(waiting("ses_child")).toEqual(["per_1"]);
  expect(waiting("ses_gone")).toEqual([]);
  expect(parents).toEqual(["ses_child ses_parent"]);
});

test("a request answered while its session is read does not come back", async () => {
  await withSessions(async (id) => {
    applyGlobalBlockingRequestEvents("/project", [{ type: "permission.replied", properties: { sessionID: id, requestID: "per_3" } }]);
    return session(id, "ses_parent");
  }, () => seedUnlistedSessionRequests(snapshot({
    ses_late: { permissions: [permission("ses_late", "per_3")], forms: [], pages: [] },
  }), () => undefined));
  expect(waiting("ses_late")).toEqual([]);
});
