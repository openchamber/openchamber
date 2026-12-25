import { expect, test } from "nsh/test";

import { noteSessionChildEvent } from "@/sync/session-children-window";

import { parentOfSession } from "../../src/state/session-events-bridge";

test("a subagent known only from the server's index of children still has its lead session", () => {
  expect(parentOfSession("ses_child")).toBeUndefined();
  noteSessionChildEvent({ type: "session.created", properties: { info: {
    id: "ses_child", title: "child", projectID: "project", directory: "/project", parentID: "ses_lead", cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 },
  } } });
  expect(parentOfSession("ses_child")).toBe("ses_lead");
});
