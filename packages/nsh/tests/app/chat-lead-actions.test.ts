import { describe, expect, test } from "nsh/test";

import type { Session } from "@/lib/opencode/model";
import { commitStagedRevert, findLiveSession } from "@/sync/session-actions";
import { mirrorSessionIntoLiveStores } from "@/sync/live-session-writes";

describe("the lead digest's session-actions steps without action refs", () => {
  const session: Session = {
    id: "ses_lead", projectID: "project", directory: "/work/app", title: "Lead", cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1_700_000_000_000, updated: 1_700_000_000_000 },
  };

  test("sendLeadReply's commitStagedRevert finds no staged revert and resolves", async () => {
    expect(await commitStagedRevert("ses_lead", "/work/app")).toBe(undefined);
  });

  test("patchSessionMetadata's mirror into the live stores is a no-op", () => {
    expect(() => mirrorSessionIntoLiveStores(session, "/work/app")).not.toThrow();
    expect(() => mirrorSessionIntoLiveStores(session)).not.toThrow();
  });

  test("the live session lookup the revert step reads is empty", () => {
    expect(findLiveSession("ses_lead")).toBeNull();
  });
});
