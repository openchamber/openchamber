import { describe, expect, test } from "bun:test";
import { isRestorableOnItsOwn } from "@/sync/session-restore-rule";
const session = (id, parentID, archived) => {
  const value = { id };
  if (parentID)
    value.parentID = parentID;
  if (archived !== undefined)
    value.time = { created: 1, updated: 1, archived };
  return value;
};
const entities = new Map([
  ["live", session("live")],
  ["archived", session("archived", undefined, 5)],
  ["zero-archived", session("zero-archived", undefined, 0)],
  ["no-time", { id: "no-time" }]
]);

describe("isRestorableOnItsOwn", () => {
  test("root session", () => {
    expect(isRestorableOnItsOwn(session("r"), entities));
  });
  test("empty parent id", () => {
    expect(isRestorableOnItsOwn({ id: "r", parentID: "" }, entities));
  });
  test("live parent", () => {
    expect(isRestorableOnItsOwn(session("c", "live"), entities));
  });
  test("archived parent", () => {
    expect(isRestorableOnItsOwn(session("c", "archived"), entities));
  });
  test("parent archived at 0", () => {
    expect(isRestorableOnItsOwn(session("c", "zero-archived"), entities));
  });
  test("parent without time", () => {
    expect(isRestorableOnItsOwn(session("c", "no-time"), entities));
  });
  test("missing parent", () => {
    expect(isRestorableOnItsOwn(session("c", "gone"), entities));
  });
  test("empty map", () => {
    expect(isRestorableOnItsOwn(session("c", "live"), new Map));
  });
});
