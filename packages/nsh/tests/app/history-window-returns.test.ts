import "../../src/host/install";

import { describe, expect, test } from "nsh/test";

import { opencodeClient } from "@/lib/opencode/client";
import type { Session } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { forgetHistoryWindow, readHistoryWindow } from "../../src/app/chat/history-window";

const row = (id: string, updated: number): Session => ({
  id, title: id, projectID: "project", directory: "/p", cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated },
});

describe("a chat's history read for the status column and the prompt history", () => {
  test("is read again after the chat changed or was forgotten, not on every return", async () => {
    let reads = 0;
    const now = Date.now;
    let ahead = 0;
    Date.now = () => now() + ahead;
    Object.assign(opencodeClient, { getSessionMessages: async () => { reads += 1; return { items: [], cursor: {} }; } });
    try {
      useGlobalSessionsStore.getState().upsertSession(row("ses_kept", 10));
      await readHistoryWindow("ses_kept", "/p");
      ahead += 60_000;
      await readHistoryWindow("ses_kept", "/p");
      expect(reads).toBe(1);
      useGlobalSessionsStore.getState().upsertSession(row("ses_kept", 11));
      await readHistoryWindow("ses_kept", "/p");
      expect(reads).toBe(2);
      forgetHistoryWindow("ses_kept", "/p");
      await readHistoryWindow("ses_kept", "/p");
      expect(reads).toBe(3);
      await readHistoryWindow("ses_unlisted", "/p");
      ahead += 60_000;
      await readHistoryWindow("ses_unlisted", "/p");
      expect(reads).toBe(5);
    } finally {
      Date.now = now;
    }
  });
});
