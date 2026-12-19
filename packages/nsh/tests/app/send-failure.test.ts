import { describe, expect, test } from "nsh/test";

import { AgentUnavailableError, OpencodeApiError } from "@/lib/opencode/client";
import { markAmbiguousTransportFailure, markUndeliveredTransportFailure } from "@/lib/relay/transport-error";
import { AttachmentPathSaveError } from "@/sync/model-attachment-paths";

import { sendFailureMessage } from "../../src/app/composer/send-failure";

const NOT_SENT = "Message failed to send. Attachments restored.";

describe("what a failed send says", () => {
  test("a dropped connection says nothing unless attachments came back with the text", () => {
    for (const text of ["Failed to fetch", "Request timed out", "504 Gateway Timeout", "failed to send message"]) {
      expect(sendFailureMessage(new Error(text), false)).toBeNull();
      expect(sendFailureMessage(new Error(text), true)).toBe("Failed to send attachments. Try fewer files or smaller images.");
    }
  });

  test("a transport that lost the message, or a server switched mid-send, says it was not sent", () => {
    expect(sendFailureMessage(markUndeliveredTransportFailure(new Error("relay closed")), false)).toBe(NOT_SENT);
    expect(sendFailureMessage(new Error("send", { cause: markAmbiguousTransportFailure(new Error("relay closed")) }), false)).toBe(NOT_SENT);
    expect(sendFailureMessage(new Error("runtime changed"), false)).toBe(NOT_SENT);
    expect(sendFailureMessage(new Error(""), false)).toBe(NOT_SENT);
  });

  test("the server's reason is named: the agent, the skill, the files, or its own words", () => {
    const skill = new OpencodeApiError("session.prompt", "no", { status: 400, cause: { _tag: "SkillLoadError", skill: "deploy" } });
    expect(sendFailureMessage(new AgentUnavailableError("scout"), false)).toContain("scout");
    expect(sendFailureMessage(skill, false)).toContain("deploy");
    expect(sendFailureMessage(new AttachmentPathSaveError(["a.png", "b.png"]), true)).toContain("a.png, b.png");
    expect(sendFailureMessage(new Error("The model is not allowed"), false)).toBe("The model is not allowed");
    expect(sendFailureMessage(new Error("413 Payload Too Large"), true)).toBe("Attachments are too large to send. Please try reducing the number or size of images.");
  });
});
