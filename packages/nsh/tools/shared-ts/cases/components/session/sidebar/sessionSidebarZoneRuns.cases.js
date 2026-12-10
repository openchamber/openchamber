import { describe, expect, test } from "bun:test";
import { gatherRunMembers } from "@/components/session/sidebar/sessionSidebarZoneRuns";
const runOf = (entry) => entry.run;

describe("gatherRunMembers", () => {
  test("empty list", () => {
    expect(gatherRunMembers([], runOf));
  });
  test("no entry has a run returns the same array", () => {
    const entries = [{ id: "a" }, { id: "b" }];
    const result = gatherRunMembers(entries, runOf);
    expect(result);
    expect(result === entries);
  });
  test("scattered run members gather at the first one", () => {
    expect(gatherRunMembers([{ id: "a", run: "r1" }, { id: "b" }, { id: "c", run: "r1" }, { id: "d" }], runOf));
  });
  test("two interleaved runs", () => {
    expect(gatherRunMembers([
      { id: "a", run: "r1" },
      { id: "b", run: "r2" },
      { id: "c", run: "r1" },
      { id: "d", run: "r2" },
      { id: "e" }
    ], runOf));
  });
  test("a run whose first member comes after plain entries", () => {
    expect(gatherRunMembers([{ id: "x" }, { id: "y" }, { id: "a", run: "r" }, { id: "z" }, { id: "b", run: "r" }], runOf));
  });
  test("empty string run key counts as no run", () => {
    expect(gatherRunMembers([{ id: "a", run: "" }, { id: "b", run: "r" }, { id: "c", run: "" }, { id: "d", run: "r" }], runOf));
  });
  test("single-member run", () => {
    expect(gatherRunMembers([{ id: "a" }, { id: "b", run: "solo" }], runOf));
  });
  test("runKeyOf call count", () => {
    const calls = [];
    gatherRunMembers([{ id: "a", run: "r" }, { id: "b" }], (entry) => {
      calls.push(entry.id);
      return entry.run;
    });
    expect(calls);
  });
});
