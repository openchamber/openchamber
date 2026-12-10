import { describe, expect, test } from "bun:test";
import {
  getOriginalSessionID,
  getReviewSessionID,
  getSessionMetadata,
  isReviewSession,
  withReviewSessionLink,
  withReviewSessionMarker,
  withoutReviewSessionLink
} from "@/lib/sessionReviewMetadata";
const session = (metadata) => ({ metadata });
const sessions = [
  null,
  undefined,
  session(undefined),
  session({}),
  session({ openchamber: "x" }),
  session({ openchamber: [] }),
  session({ openchamber: { reviewSessionID: "rev1" } }),
  session({ openchamber: { reviewSessionID: "   " } }),
  session({ openchamber: { reviewSessionID: 5 } }),
  session({ openchamber: { kind: "review", originalSessionID: "orig1" } }),
  session({ openchamber: { kind: "review", originalSessionID: "" } }),
  session({ openchamber: { kind: "review" } }),
  session({ openchamber: { kind: "other", originalSessionID: "orig1" } }),
  session({ openchamber: { originalSessionID: " orig2 " } })
];

describe("getSessionMetadata", () => {
  test("various sessions", () => {
    expect(sessions.map(getSessionMetadata));
  });
});

describe("getReviewSessionID", () => {
  test("various sessions", () => {
    expect(sessions.map(getReviewSessionID));
  });
});

describe("getOriginalSessionID", () => {
  test("various sessions", () => {
    expect(sessions.map(getOriginalSessionID));
  });
});

describe("isReviewSession", () => {
  test("various sessions", () => {
    expect(sessions.map(isReviewSession));
  });
});

describe("withReviewSessionLink", () => {
  test("empty metadata", () => {
    expect(withReviewSessionLink({}, "rev"));
  });
  test("keeps other keys", () => {
    expect(withReviewSessionLink({ other: 1, openchamber: { kind: "review", originalSessionID: "o", goal: { id: "g" } } }, "rev"));
  });
  test("replaces a non-record namespace", () => {
    expect(withReviewSessionLink({ openchamber: "bad" }, "rev"));
  });
  test("overwrites an existing link", () => {
    expect(withReviewSessionLink({ openchamber: { reviewSessionID: "old" } }, "new"));
  });
});

describe("withReviewSessionMarker", () => {
  test("empty metadata", () => {
    expect(withReviewSessionMarker({}, "orig"));
  });
  test("keeps other keys", () => {
    expect(withReviewSessionMarker({ a: "b", openchamber: { reviewSessionID: "r" } }, "orig"));
  });
});

describe("withoutReviewSessionLink", () => {
  test("no matching link returns input", () => {
    const metadata = { openchamber: { reviewSessionID: "a" } };
    expect(withoutReviewSessionLink(metadata, "b") === metadata);
    expect(withoutReviewSessionLink({}, "b"));
  });
  test("removes the only key and the namespace", () => {
    expect(withoutReviewSessionLink({ x: 1, openchamber: { reviewSessionID: "a" } }, "a"));
  });
  test("keeps other namespace keys", () => {
    expect(withoutReviewSessionLink({ openchamber: { reviewSessionID: "a", kind: "review", originalSessionID: "o" } }, "a"));
  });
  test("does not mutate input", () => {
    const metadata = { openchamber: { reviewSessionID: "a" } };
    withoutReviewSessionLink(metadata, "a");
    expect(metadata);
  });
});
