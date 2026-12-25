import { expect, test } from "nsh/test";

import { delay } from "@/lib/timing/delay";
import { chatStill, comingChatWidth, expectChatGrowth, noteChatWidth } from "../../src/ui/motion/chat-width";

test("a panel's new size gives the chat its next width before the layout reports it", () => {
  noteChatWidth(818);
  expectChatGrowth(-634);
  expectChatGrowth(310);
  expect(comingChatWidth(818)).toBe(494);
  noteChatWidth(494);
  expect(comingChatWidth(818)).toBe(494);
  expect(comingChatWidth(494)).toBe(494);
});

test("a view of another width keeps its own", () => {
  noteChatWidth(818);
  expectChatGrowth(-324);
  expect(comingChatWidth(360)).toBe(360);
  expect(comingChatWidth(0)).toBe(0);
});

test("the chat is still again once the panel that moves it has settled", async () => {
  noteChatWidth(818);
  expectChatGrowth(-324);
  expect(chatStill()).toBe(true);
  expectChatGrowth(634, 160);
  expectChatGrowth(-310, 20);
  await delay(70);
  expect(chatStill()).toBe(false);
  await delay(200);
  expect(chatStill()).toBe(true);
});
