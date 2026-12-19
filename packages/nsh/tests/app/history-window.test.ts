import { expect, test } from "nsh/test";

import { opencodeClient } from "@/lib/opencode/client";

import { forgetHistoryWindow, readHistoryWindow } from "../../src/app/chat/history-window";

test("readers of one opening chat share a read, and a forgotten or larger window is read again", async () => {
  const read = opencodeClient.getSessionMessages;
  const limits: (number | undefined)[] = [];
  opencodeClient.getSessionMessages = async (_id, options) => {
    limits.push(options?.limit);
    return { items: [], cursor: {} };
  };
  try {
    await Promise.all([readHistoryWindow("s", "/p"), readHistoryWindow("s", "/p", 100)]);
    await readHistoryWindow("s", "/p");
    expect(limits).toEqual([200]);
    await readHistoryWindow("other", "/p");
    await readHistoryWindow("s", "/p", 260);
    expect(limits).toEqual([200, 200, 260]);
    forgetHistoryWindow("s", "/p");
    await readHistoryWindow("s", "/p");
    expect(limits).toEqual([200, 200, 260, 200]);
  } finally {
    opencodeClient.getSessionMessages = read;
  }
});

test("a failed read is not shared with the next reader", async () => {
  const read = opencodeClient.getSessionMessages;
  let reads = 0;
  opencodeClient.getSessionMessages = async () => {
    reads += 1;
    if (reads === 1) throw new Error("offline");
    return { items: [], cursor: {} };
  };
  try {
    await readHistoryWindow("failing", "/p").catch(() => undefined);
    await readHistoryWindow("failing", "/p");
    expect(reads).toBe(2);
  } finally {
    opencodeClient.getSessionMessages = read;
  }
});
