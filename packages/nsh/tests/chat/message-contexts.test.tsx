import "../../src/host/install";

import { describe, expect, test } from "nsh/test";

import { contextPayloadFromDraft, createContextPart, type ContextPartPayload } from "@/lib/messages/contextParts";
import { toJsonRecord } from "@/lib/opencode/json";

import { contextsByPrompt, withCards, type ContextRecord } from "../../src/chat/message-contexts";

const comment = (id: string, text: string): ContextRecord => {
  const part = createContextPart(contextPayloadFromDraft({
    id: "draft", sessionKey: "ses_1", createdAt: 1, source: "file", fileLabel: "src/app.ts", startLine: 3, endLine: 5, code: "x", language: "ts", text,
  }));
  return { id, text: part.text, metadata: toJsonRecord(part.metadata) };
};

const shown = (records: ContextRecord[], prompts: string[]) =>
  [...contextsByPrompt("ses_1", records, prompts)].map(([id, contexts]) => [id, contexts.map(({ payload }) => ("text" in payload ? payload.text : payload.kind))]);

describe("which prompt a comment belongs to", () => {
  test("the first prompt after it, in the order the comments were sent", () => {
    expect(shown([comment("msg_04", "second"), comment("msg_03", "first"), comment("msg_01", "old")], ["msg_02", "msg_05"]))
      .toEqual([["msg_02", ["old"]], ["msg_05", ["first", "second"]]]);
  });

  test("a comment no prompt followed yet shows nowhere", () => {
    expect(shown([comment("msg_09", "waiting")], ["msg_02"])).toEqual([]);
  });

  test("a session or an issue a link names stays with its prompt and has no card", () => {
    const named = (id: string, payload: ContextPartPayload): ContextRecord => ({ id, text: "context", metadata: toJsonRecord({ openchamberContext: payload }) });
    const records = [
      named("msg_01", { kind: "session", sessionId: "ses_9", title: "Other" }),
      named("msg_02", { kind: "tracker-item", provider: "linear", identifier: "OPE-282", title: "Some title", url: "https://linear.app/o/issue/OPE-282" }),
      comment("msg_03", "typed"),
      named("msg_04", { kind: "guest-issue", providerId: "demo", id: "DEMO-12", title: "Guest", url: "https://tasks.example.com/DEMO-12" }),
    ];
    const contexts = contextsByPrompt("ses_1", records, ["msg_05"]).get("msg_05") ?? [];
    expect(contexts.map(({ payload }) => payload.kind)).toEqual(["session", "tracker-item", "code-comment", "guest-issue"]);
    expect(withCards(contexts).map(({ payload }) => payload.kind)).toEqual(["code-comment"]);
  });

  test("other synthetic messages are left out", () => {
    const records: ContextRecord[] = [
      { id: "msg_01", text: "Continuing after restart", metadata: { notice: "restart" } },
      { id: "msg_02", text: "no metadata" },
    ];
    expect(shown(records, ["msg_05"])).toEqual([]);
  });
});
