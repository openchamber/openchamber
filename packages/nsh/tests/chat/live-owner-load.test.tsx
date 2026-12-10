import "../../src/host/install";
import { expect, test } from "nsh/test";

test("the main chat owner loads with its live contracts", async () => {
  const { LiveChatScreen } = await import("../../src/chat/LiveChatScreen");
  expect(LiveChatScreen instanceof Function).toBe(true);
});
