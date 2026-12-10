import { describe, expect, test } from "bun:test";
import { linearStateCategory, storedTrackerLinkKind } from "@/lib/trackers/legacyLinear";

describe("linearStateCategory", () => {
  test("every known type", () => {
    expect(["triage", "backlog", "unstarted", "started", "completed", "canceled", "duplicate"].map(linearStateCategory));
  });
  test("unknown type", () => {
    expect(linearStateCategory("blocked"));
  });
  test("wrong case", () => {
    expect(linearStateCategory("Started"));
  });
  test("empty string", () => {
    expect(linearStateCategory(""));
  });
  test("null", () => {
    expect(linearStateCategory(null));
  });
  test("undefined", () => {
    expect(linearStateCategory(undefined));
  });
  test("Map prototype key", () => {
    expect(linearStateCategory("constructor"));
  });
});

describe("storedTrackerLinkKind", () => {
  test("linear", () => {
    expect(storedTrackerLinkKind("linear"));
  });
  test("github", () => {
    expect(storedTrackerLinkKind("github"));
  });
  test("empty string", () => {
    expect(storedTrackerLinkKind(""));
  });
  test("uppercase linear", () => {
    expect(storedTrackerLinkKind("Linear"));
  });
});
