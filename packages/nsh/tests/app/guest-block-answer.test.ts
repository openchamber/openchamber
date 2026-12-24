import { expect, test } from "nsh/test";

import { answerGuestBlock } from "../../src/app/guests/block-answer";

test("a block's page answers only from a click the app can attest", async () => {
  const sent: string[] = [];
  const block = { call: { name: "Ticket", args: {}, answered: null }, entry: "ticket.html", answer: async (text: string) => { sent.push(text); } };
  const refused = (answer: Promise<void>) => answer.then(() => "", (error: Error) => error.message);
  expect(await refused(answerGuestBlock(block, false, "no click"))).toBe("answerBlock works only from a click.");
  expect(await refused(answerGuestBlock(block, undefined, "unknown"))).toContain("cannot answer a block");
  expect(await refused(answerGuestBlock(undefined, true, "no block"))).toContain("Only a block in the chat");
  expect(sent).toEqual([]);
  await answerGuestBlock(block, true, "Picked");
  expect(sent).toEqual(["Picked"]);
});
