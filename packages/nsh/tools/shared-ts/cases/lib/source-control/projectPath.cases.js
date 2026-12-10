import { describe, expect, test } from "bun:test";
import { joinProjectPath, splitProjectPath } from "@/lib/source-control/projectPath";

describe("joinProjectPath", () => {
  test("owner and name", () => {
    expect([joinProjectPath("owner", "repo"), joinProjectPath("group/sub", "repo")]);
  });
  test("empty owner or name", () => {
    expect([joinProjectPath("", "repo"), joinProjectPath("owner", ""), joinProjectPath("", "")]);
  });
  test("unicode", () => {
    expect(joinProjectPath("власник", "репо\uD83D\uDE42"));
  });
});

describe("splitProjectPath", () => {
  test("no slash", () => {
    expect([splitProjectPath("repo"), splitProjectPath("")]);
  });
  test("one slash", () => {
    expect(splitProjectPath("owner/repo"));
  });
  test("nested groups split at the last slash", () => {
    expect(splitProjectPath("group/sub/team/repo"));
  });
  test("edge slashes", () => {
    expect([splitProjectPath("/repo"), splitProjectPath("owner/"), splitProjectPath("/"), splitProjectPath("a//b")]);
  });
  test("round trip", () => {
    const parts = splitProjectPath("g/s/r");
    expect(joinProjectPath(parts.owner, parts.repo));
  });
});
