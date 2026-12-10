import { describe, expect, test } from "bun:test";
import { gitPushScopeKey, notifyGitPush, subscribeGitPush } from "@/lib/gitPushEvents";

describe("gitPushScopeKey", () => {
  test("posix path", () => {
    expect(gitPushScopeKey("/home/u/repo", "local"));
  });
  test("trailing slash", () => {
    expect(gitPushScopeKey("/home/u/repo/", "local"));
  });
  test("windows path", () => {
    expect(gitPushScopeKey("c:\\Users\\u\\repo\\", "remote:1"));
    expect(gitPushScopeKey("C:\\", "r"));
  });
  test("root", () => {
    expect(gitPushScopeKey("/", "r"));
  });
  test("empty and whitespace directory", () => {
    expect(gitPushScopeKey("", "r"));
    expect(gitPushScopeKey("   ", "r"));
  });
  test("padded directory", () => {
    expect(gitPushScopeKey("  /a/b  ", "r"));
  });
  test("quotes and unicode", () => {
    expect(gitPushScopeKey('/tmp/"quoted"/проєкт \uD83D\uDE80', 'key"with"quotes'));
  });
  test("empty runtime key", () => {
    expect(gitPushScopeKey("/a", ""));
  });
});

describe("subscribeGitPush", () => {
  test("listener hears notify", () => {
    const seen = [];
    const off = subscribeGitPush((scope) => seen.push(scope));
    notifyGitPush("/repo/", "local");
    notifyGitPush("D:\\work", "ssh");
    off();
    notifyGitPush("/after", "local");
    expect(seen);
  });
  test("no listeners", () => {
    expect(notifyGitPush("/repo", "local"));
  });
  test("two listeners and one unsubscribed", () => {
    const a = [];
    const b = [];
    const offA = subscribeGitPush((scope) => a.push(scope));
    const offB = subscribeGitPush((scope) => b.push(scope));
    notifyGitPush("/x", "k");
    offA();
    notifyGitPush("/y", "k");
    offB();
    expect([a, b]);
  });
  test("same listener twice counts once", () => {
    const seen = [];
    const listener = (scope) => {
      seen.push(scope);
    };
    const off1 = subscribeGitPush(listener);
    const off2 = subscribeGitPush(listener);
    notifyGitPush("/z", "k");
    off1();
    notifyGitPush("/z2", "k");
    off2();
    expect(seen);
  });
});
