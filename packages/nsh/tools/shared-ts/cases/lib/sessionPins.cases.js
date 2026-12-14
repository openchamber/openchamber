import { describe, expect, test } from "bun:test";
import * as m from "@/lib/sessionPins";

const session = (metadata) => ({ id: "s1", title: "s1", time: { created: 1, updated: 1 }, ...(metadata === undefined ? {} : { metadata }) });

const metadatas = [
  undefined,
  null,
  {},
  { openchamber: {} },
  { openchamber: { pinned: { at: 5 } } },
  { openchamber: { pinned: { at: 5, list: "later" } } },
  { openchamber: { pinned: { at: 5, list: "" } } },
  { openchamber: { pinned: { at: "5" } } },
  { openchamber: { pinned: true } },
  { openchamber: { pinned: { at: 5 }, lead: { at: 2 } }, other: 1 },
  { openchamber: "x" },
];

describe("lib/sessionPins", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });

  test("getPinnedSessionKey normalizes the directory and needs all three parts", () => {
    expect([
      m.getPinnedSessionKey("local", "/repo", "s1"),
      m.getPinnedSessionKey("local", "/repo/", "s1"),
      m.getPinnedSessionKey("local", "/repo/./sub/..", "s1"),
      m.getPinnedSessionKey("", "/repo", "s1"),
      m.getPinnedSessionKey("local", "", "s1"),
      m.getPinnedSessionKey("local", "/repo", ""),
    ]);
  });

  test("isSessionPinnedInMetadata, isPinnedMetadata and getSessionPinList read the pin", () => {
    expect(metadatas.map((metadata) => [
      m.isSessionPinnedInMetadata(session(metadata)),
      metadata && typeof metadata === "object" ? m.isPinnedMetadata(metadata) : null,
      m.getSessionPinList(session(metadata)),
    ]));
    expect([m.isSessionPinnedInMetadata(null), m.isSessionPinnedInMetadata(undefined), m.getSessionPinList(null)]);
  });

  test("withSessionPinned adds, moves and removes the pin and keeps the rest", () => {
    const base = { openchamber: { lead: { at: 2 } }, other: 1 };
    const pinned = m.withSessionPinned(base, true, 10);
    const listed = m.withSessionPinned(pinned, true, 20, "later");
    const back = m.withSessionPinned(listed, true, 30, null);
    const unpinned = m.withSessionPinned(back, false, 40);
    expect([pinned, listed, back, unpinned]);
    expect([
      m.withSessionPinned(pinned, true, 50) === pinned,
      m.withSessionPinned(listed, true, 50, "later") === listed,
      m.withSessionPinned(base, false, 50) === base,
      m.withSessionPinned({}, true, 7, "default"),
      m.withSessionPinned({ openchamber: "x" }, true, 8),
      m.withSessionPinned({ openchamber: { pinned: { at: "bad" } } }, true, 9, "later"),
    ]);
  });
});
