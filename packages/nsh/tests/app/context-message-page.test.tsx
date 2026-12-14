import { expect, test } from "nsh/test";

import type { MessagePage } from "@/lib/opencode/client";

import { contextMessagePage } from "../../src/app/context-panel/context-message-page";

const message = (id: string, created: number): MessagePage["items"][number] => ({
  info: { id, sessionID: "session", role: "synthetic", time: { created }, text: "Context" },
  parts: [],
});

test("the Context page counts a message once and stops at the revert boundary", () => {
  const older = message("older", 1);
  const context = message("context", 2);
  const reverted = message("reverted", 3);
  const items = [reverted, context, context, older];
  expect(contextMessagePage(items)).toEqual([older, context, reverted]);
  expect(contextMessagePage(items, reverted.info.id)).toEqual([older, context]);
  expect(contextMessagePage(items, "outside-page")).toEqual([older, context, reverted]);
});
