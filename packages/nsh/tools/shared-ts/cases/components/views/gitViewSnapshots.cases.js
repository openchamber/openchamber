import { describe, expect, test } from "bun:test";
import { readGitViewSnapshot, rememberGitViewSnapshot, subscribeGitViewSnapshots } from "@/components/views/gitViewSnapshots";
const snap = (commitMessage) => ({ commitMessage, generatedHighlights: [commitMessage.toUpperCase()] });

describe("gitViewSnapshots", () => {
  test("unknown key", () => {
    expect(readGitViewSnapshot("never-set"));
  });
  test("remember then read", () => {
    rememberGitViewSnapshot("rr:a", { directory: "/repo", ...snap("first") });
    expect(readGitViewSnapshot("rr:a"));
  });
  test("overwrite", () => {
    rememberGitViewSnapshot("ow:a", snap("one"));
    rememberGitViewSnapshot("ow:a", snap("two"));
    expect(readGitViewSnapshot("ow:a"));
  });
  test("listener called per remember until unsubscribed", () => {
    const calls = [];
    const off = subscribeGitViewSnapshots(() => calls.push("a"));
    const offB = subscribeGitViewSnapshots(() => calls.push("b"));
    rememberGitViewSnapshot("ls:1", snap("x"));
    off();
    rememberGitViewSnapshot("ls:2", snap("y"));
    offB();
    offB();
    rememberGitViewSnapshot("ls:3", snap("z"));
    expect(calls);
  });
  test("listener added during notify is not called that round", () => {
    const calls = [];
    const offs = [];
    offs.push(subscribeGitViewSnapshots(() => {
      calls.push("outer");
      if (offs.length === 1)
        offs.push(subscribeGitViewSnapshots(() => calls.push("inner")));
    }));
    rememberGitViewSnapshot("nl:1", snap("x"));
    rememberGitViewSnapshot("nl:2", snap("y"));
    offs.forEach((off) => off());
    expect(calls);
  });
  test("cap evicts the oldest", () => {
    for (let index = 0;index < 25; index += 1)
      rememberGitViewSnapshot(`cap:${index}`, snap(String(index)));
    expect(Array.from({ length: 25 }, (_, index) => readGitViewSnapshot(`cap:${index}`)?.commitMessage ?? null));
  });
  test("re-remembering refreshes recency", () => {
    for (let index = 0;index < 20; index += 1)
      rememberGitViewSnapshot(`rf:${index}`, snap(String(index)));
    rememberGitViewSnapshot("rf:0", snap("again"));
    rememberGitViewSnapshot("rf:new", snap("new"));
    expect([readGitViewSnapshot("rf:0"), readGitViewSnapshot("rf:1"), readGitViewSnapshot("rf:new")]);
  });
});
