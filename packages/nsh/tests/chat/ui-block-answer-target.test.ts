import { signal } from "nsh";
import { expect, test } from "nsh/test";

import { opencodeClient } from "@/lib/opencode/client";
import type { Message } from "@/lib/opencode/model";

import { setStagedRevert } from "../../src/chat/staged-reverts";
import { createUiBlockAnswers } from "../../src/chat/ui-block-answers";

test("an answer commits the staged revert of its own chat, not of the one shown since", async () => {
  const committed: string[] = [];
  const { commitRevert, resumeWithSyntheticInput } = opencodeClient;
  opencodeClient.commitRevert = async (id) => { committed.push(id); };
  opencodeClient.resumeWithSyntheticInput = async () => undefined;
  const sessionId = signal("ses_1");
  const revert = signal<string | null>(null);
  const answers = createUiBlockAnswers({ sessionId, revert, notices: () => [], historyRead: () => true });
  const send = (id: string) => {
    sessionId.set(id);
    const sending = answers.send({ sessionId: id, messageId: "msg_1", directory: "/work", block: "0" }, { label: "Yes" }, "Yes");
    sessionId.set("ses_2");
    return sending;
  };
  revert.set("msg_of_the_second");
  await send("ses_1");
  expect(committed).toEqual([]);

  revert.set(null);
  setStagedRevert("ses_1", "msg_1");
  await send("ses_1");
  expect(committed).toEqual(["ses_1"]);

  setStagedRevert("ses_1", null);
  Object.assign(opencodeClient, { commitRevert, resumeWithSyntheticInput });
});

test("an answer comes from the read history, the first one given counts, and none is certain only once the history is read", () => {
  const answered = (id: string, value: string): Message => ({
    id, role: "synthetic", sessionID: "", time: { created: 1 }, text: value,
    metadata: { openchamberUiBlockAnswer: { messageId: "msg_1", block: "0", answer: { picks: [{ value }], values: {}, skipped: [] } } },
  });
  const notices = signal<readonly Message[]>([]);
  const historyRead = signal(false);
  const answers = createUiBlockAnswers({ sessionId: () => "ses_1", revert: () => null, notices, historyRead });
  const target = { sessionId: "ses_1", messageId: "msg_1", directory: "/work", block: "0" };
  expect(answers.answerOf(target)).toBeUndefined();
  historyRead.set(true);
  expect(answers.answerOf(target)).toBeNull();
  notices.set([answered("msg_3", "second"), answered("msg_2", "first")]);
  expect(answers.answerOf(target)?.picks).toEqual([{ value: "first" }]);
  expect(answers.answerOf({ ...target, block: "1" })).toBeNull();
  historyRead.set(false);
  expect(answers.answerOf(target)?.picks).toEqual([{ value: "first" }]);
});
