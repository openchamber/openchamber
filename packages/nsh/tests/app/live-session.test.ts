import { expect, test } from "nsh/test";

import type { SyncEvent } from "@/lib/opencode/events";
import { INITIAL_STATE } from "@/sync/types";

import { createLiveSession } from "../../src/app/context-panel/live-session";
import { noticeEvents } from "../../src/state/session-event-notices";

const session = { id: "s", title: "S", directory: "/repo", projectID: "repo", version: "1", time: { created: 1, updated: 1 } };

test("following a session leaves the stores' shared defaults alone", () => {
  const before = JSON.stringify(INITIAL_STATE);
  const live = createLiveSession("s");
  live.replace({ session, items: [] }, []);
  const renamed: SyncEvent = { type: "session.patched", properties: { sessionID: "s", patch: { title: "Renamed", time: { updated: 2 } } } };
  live.apply([renamed]);
  expect(live.page()?.session?.title).toBe("Renamed");
  expect(JSON.stringify(INITIAL_STATE)).toBe(before);
});

test("an event that a read already brought adds no second message", () => {
  const notice = { kind: "session.instructions.updated", data: JSON.stringify({ sessionID: "s", text: "Rules", eventID: "evt_one", eventCreated: 3 }) };
  const events = noticeEvents(notice).map(({ event }) => event);
  const first = createLiveSession("s");
  first.replace({ session, items: [] }, events);
  const items = first.page()?.messages ?? [];
  expect(items.length).toBe(1);
  const second = createLiveSession("s");
  second.replace({ session, items }, noticeEvents(notice).map(({ event }) => event));
  expect(second.page()?.messages?.length).toBe(1);
});
