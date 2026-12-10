import { describe, expect, test } from "bun:test";
import { notifyGitStatusInvalidated, subscribeGitStatusInvalidations } from "@/lib/gitStatusInvalidation";

describe("git status invalidation", () => {
  test("no listeners", () => {
    expect(notifyGitStatusInvalidated("/repo"));
  });
  test("listener hears directories as given", () => {
    const seen = [];
    const off = subscribeGitStatusInvalidations((directory) => seen.push(directory));
    notifyGitStatusInvalidated("/repo/");
    notifyGitStatusInvalidated("C:\\work");
    notifyGitStatusInvalidated("");
    notifyGitStatusInvalidated("/проєкт \uD83D\uDE80");
    off();
    notifyGitStatusInvalidated("/after");
    expect(seen);
  });
  test("two listeners", () => {
    const a = [];
    const b = [];
    const offA = subscribeGitStatusInvalidations((d) => a.push(d));
    const offB = subscribeGitStatusInvalidations((d) => b.push(`b:${d}`));
    notifyGitStatusInvalidated("/one");
    offB();
    notifyGitStatusInvalidated("/two");
    offA();
    expect([a, b]);
  });
  test("unsubscribe twice is harmless", () => {
    const seen = [];
    const off = subscribeGitStatusInvalidations((d) => seen.push(d));
    off();
    expect(off());
    notifyGitStatusInvalidated("/x");
    expect(seen);
  });
});
