import "../../src/host/install";

import { describe, expect, test } from "nsh/test";

import { contextPayloadFromDraft, createContextPart } from "@/lib/messages/contextParts";
import { toJsonRecord } from "@/lib/opencode/json";

import { contextsByPrompt, type ContextRecord } from "../../src/chat/message-contexts";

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

  test("other synthetic messages and references that are no comment are left out", () => {
    const records: ContextRecord[] = [
      { id: "msg_01", text: "Continuing after restart", metadata: { notice: "restart" } },
      { id: "msg_02", text: "no metadata" },
      { id: "msg_03", text: "", metadata: { openchamberContext: { kind: "session", sessionId: "ses_9", title: "Other" } } },
    ];
    expect(shown(records, ["msg_05"])).toEqual([]);
  });
});
