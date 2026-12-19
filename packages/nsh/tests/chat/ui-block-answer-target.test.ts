import { signal } from "nsh";
import { expect, test } from "nsh/test";

import { opencodeClient } from "@/lib/opencode/client";

import { setStagedRevert } from "../../src/chat/staged-reverts";
import { createUiBlockAnswers } from "../../src/chat/ui-block-answers";

test("an answer commits the staged revert of its own chat, not of the one shown since", async () => {
  const committed: string[] = [];
  const { commitRevert, resumeWithSyntheticInput } = opencodeClient;
  opencodeClient.commitRevert = async (id) => { committed.push(id); };
  opencodeClient.resumeWithSyntheticInput = async () => undefined;
  const sessionId = signal("ses_1");
  const revert = signal<string | null>(null);
  const answers = createUiBlockAnswers({ sessionId, directory: () => "/work", busy: () => false, revert, load: async () => [] });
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
