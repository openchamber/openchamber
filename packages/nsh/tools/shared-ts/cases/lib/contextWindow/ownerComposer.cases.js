import { describe, expect, test } from "bun:test";
import { sendToOwnerComposer, setOwnerComposerForwarder } from "@/lib/contextWindow/ownerComposer";

describe("sendToOwnerComposer", () => {
  test("no forwarder", () => {
    setOwnerComposerForwarder(null);
    expect(sendToOwnerComposer({ kind: "text", text: "hello" }));
  });
  test("forwarder receives text", () => {
    const calls = [];
    setOwnerComposerForwarder((write) => calls.push(write));
    expect(sendToOwnerComposer({ kind: "text", text: "hello" }));
    expect(sendToOwnerComposer({ kind: "text", text: "" }));
    expect(sendToOwnerComposer({ kind: "text", text: "привіт \uD83D\uDC4B" }));
    expect(calls);
    setOwnerComposerForwarder(null);
  });
  test("forwarder receives references", () => {
    const calls = [];
    setOwnerComposerForwarder((write) => calls.push(write));
    const write = { kind: "references", references: [], target: { sessionId: "s1" } };
    expect(sendToOwnerComposer(write));
    expect(calls);
    setOwnerComposerForwarder(null);
  });
  test("cleared forwarder", () => {
    const calls = [];
    setOwnerComposerForwarder((write) => calls.push(write));
    setOwnerComposerForwarder(null);
    expect(sendToOwnerComposer({ kind: "text", text: "after clear" }));
    expect(calls);
  });
  test("replaced forwarder", () => {
    const first = [];
    const second = [];
    setOwnerComposerForwarder((write) => first.push(write));
    setOwnerComposerForwarder((write) => second.push(write));
    expect(sendToOwnerComposer({ kind: "text", text: "x" }));
    expect([first, second]);
    setOwnerComposerForwarder(null);
  });
});
