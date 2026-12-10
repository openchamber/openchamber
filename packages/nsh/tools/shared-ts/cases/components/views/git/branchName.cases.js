import { describe, expect, test } from "bun:test";
import { sanitizeBranchNameInput } from "@/components/views/git/branchName";

describe("sanitizeBranchNameInput", () => {
  test("empty", () => {
    expect(sanitizeBranchNameInput(""));
  });
  test("plain name", () => {
    expect(sanitizeBranchNameInput("feature/login"));
  });
  test("spaces become dashes", () => {
    expect(sanitizeBranchNameInput("  my new   branch  "));
  });
  test("forbidden characters", () => {
    expect(sanitizeBranchNameInput("a~b^c:d?e*f[g\\h"));
  });
  test("control characters", () => {
    expect(sanitizeBranchNameInput("a\x01b\tcd"));
  });
  test("reflog syntax", () => {
    expect(sanitizeBranchNameInput("main@{1}"));
  });
  test("double dots", () => {
    expect(sanitizeBranchNameInput("a..b...c"));
  });
  test("repeated dashes", () => {
    expect(sanitizeBranchNameInput("a---b"));
  });
  test("leading dots and dashes per component", () => {
    expect(sanitizeBranchNameInput("-a/.b/--c"));
  });
  test("lock suffix per component", () => {
    expect(sanitizeBranchNameInput("a.lock/b.lock.lock/c"));
  });
  test("trailing dot and lock", () => {
    expect([sanitizeBranchNameInput("name."), sanitizeBranchNameInput("name.lock"), sanitizeBranchNameInput("name.lock.")]);
  });
  test("empty components dropped", () => {
    expect(sanitizeBranchNameInput("//a//b/"));
  });
  test("lone at sign", () => {
    expect([sanitizeBranchNameInput("@"), sanitizeBranchNameInput(" @ "), sanitizeBranchNameInput("@a")]);
  });
  test("Unicode and emoji kept", () => {
    expect(sanitizeBranchNameInput("фіча/кнопка \uD83D\uDE80"));
  });
  test("only forbidden characters", () => {
    expect(sanitizeBranchNameInput("~^:?*"));
  });
  test("very long input", () => {
    expect(sanitizeBranchNameInput("ab ".repeat(200)));
  });
});
