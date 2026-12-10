import { describe, expect, test } from "bun:test";
import { trackerPresentation } from "@/lib/trackers/presentation";

describe("trackerPresentation", () => {
  test("linear", () => {
    expect(trackerPresentation("linear"));
  });
  test("linear branch name", () => {
    expect(trackerPresentation("linear").branchName({ identifier: "ENG-42" }));
  });
  test("unknown tracker", () => {
    expect(trackerPresentation("jira"));
  });
  test("unknown tracker branch name", () => {
    expect(trackerPresentation("jira").branchName({ identifier: "PROJ-1" }));
  });
  test("branch name with empty identifier", () => {
    expect(trackerPresentation(null).branchName({ identifier: "" }));
  });
  test("branch name with unicode identifier", () => {
    expect(trackerPresentation("linear").branchName({ identifier: "Задача-7 \uD83D\uDE80" }));
  });
  test("null", () => {
    expect(trackerPresentation(null));
  });
  test("undefined", () => {
    expect(trackerPresentation(undefined));
  });
  test("empty string", () => {
    expect(trackerPresentation(""));
  });
  test("generic is shared", () => {
    expect(trackerPresentation("a") === trackerPresentation("b"));
  });
});
