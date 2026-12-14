import { afterEach, describe, expect, test } from "nsh/test";

import type { Session } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { applySessionMetadataChanges } from "../../src/state/session-metadata-bridge";

const session = (id: string, metadata: Session["metadata"]): Session => {
  const record: Session = {
    id, projectID: "project", directory: "/work/app", title: id, cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1_700_000_000_000, updated: 1_700_000_000_000 },
  };
  if (metadata) record.metadata = metadata;
  return record;
};

const held = (id: string) => useGlobalSessionsStore.getState().entityById.get(id);

describe("the server's metadata announcements in the global session store", () => {
  afterEach(() => useGlobalSessionsStore.getState().resetForRuntimeSwitch());

  test("a held session takes the announced metadata, so a later Track sends its write", () => {
    useGlobalSessionsStore.getState().upsertSessions([session("ses_a", { openchamber: { work: { state: "open" } } })]);
    const applied = applySessionMetadataChanges({
      revision: 2,
      items: [{ sessionId: "ses_a", metadata: JSON.stringify({ openchamber: { work: { state: "done" } } }), revision: 2 }],
    }, 1);
    expect(applied).toBe(2);
    expect(held("ses_a")?.metadata).toEqual({ openchamber: { work: { state: "done" } } });
  });

  test("a change already applied, a session the store does not hold and unreadable metadata change nothing", () => {
    useGlobalSessionsStore.getState().upsertSessions([session("ses_a", { pinned: true })]);
    applySessionMetadataChanges({
      revision: 3,
      items: [
        { sessionId: "ses_a", metadata: JSON.stringify({ pinned: false }), revision: 1 },
        { sessionId: "ses_b", metadata: JSON.stringify({ pinned: true }), revision: 2 },
        { sessionId: "ses_a", metadata: "not json", revision: 3 },
      ],
    }, 1);
    expect(held("ses_a")?.metadata).toEqual({ pinned: true });
    expect(held("ses_b")).toBeUndefined();
  });
});
