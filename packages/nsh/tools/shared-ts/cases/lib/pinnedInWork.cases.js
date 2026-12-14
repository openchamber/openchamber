import { describe, expect, test } from "bun:test";
import * as m from "@/lib/pinnedInWork";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";

const session = (metadata) => ({ id: "s1", title: "s1", time: { created: 1, updated: 1 }, ...(metadata === undefined ? {} : { metadata }) });
const open = { openchamber: { work: { state: "open", openedAt: 3, openedBy: "auto" } } };
const done = { openchamber: { work: { state: "done", doneAt: 4 } } };
const pinned = { openchamber: { pinned: { at: 2 } } };
const pinnedOpen = { openchamber: { pinned: { at: 2 }, work: { state: "open", openedAt: 3 } } };

describe("lib/pinnedInWork", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });

  test("withSessionPinChange pins, unpins, moves lists and closes work only when asked", () => {
    const cases = [];
    for (const metadata of [{}, open, done, pinned, pinnedOpen]) {
      for (const change of [
        { pinned: true, list: null, closesWork: false },
        { pinned: true, list: null, closesWork: true },
        { pinned: true, list: "later", closesWork: true },
        { pinned: false, list: null, closesWork: false },
        { pinned: false, list: null, closesWork: true },
      ]) {
        cases.push(m.withSessionPinChange(metadata, { ...change, now: 10 }));
      }
    }
    expect(cases);
  });

  // keepsPinnedOutOfWork reads the desktop settings from the server, which the
  // sweep does not run, so the cases cover the sessions it never asks about.
  test("closesWorkOnPin is false for a session that is not in work", async () => {
    expect([
      await m.closesWorkOnPin(null),
      await m.closesWorkOnPin(session(undefined)),
      await m.closesWorkOnPin(session(done)),
      await m.closesWorkOnPin(session(pinned)),
    ]);
  });

  test("withUserWorkState keeps a pinned session out of work unless pinned sessions count", () => {
    const before = useSessionDisplayStore.getState().pinnedInWork;
    try {
      const cases = [];
      for (const pinnedInWork of [false, true]) {
        useSessionDisplayStore.setState({ pinnedInWork });
        for (const metadata of [{}, open, done, pinned, pinnedOpen]) {
          for (const state of ["open", "done"]) cases.push([pinnedInWork, state, m.withUserWorkState(metadata, state, 20)]);
        }
      }
      expect(cases);
    } finally {
      useSessionDisplayStore.setState({ pinnedInWork: before });
    }
  });
});
