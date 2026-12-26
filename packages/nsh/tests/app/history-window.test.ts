import { expect, test } from "nsh/test";
import { Data } from "openchamber-native";

import { opencodeClient } from "@/lib/opencode/client";
import type { Session } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useGlobalSessionStatusStore } from "@/sync/global-session-status";

import { asksForNeighbours } from "../../src/app/sidebar/neighbour-reads";
import { forgetHistoryWindow, noteHistoryPress, readHistoryWindow, readNeighbourAhead, readOpeningPage } from "../../src/app/chat/history-window";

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

test("a chat opened by a press takes the page it was opened with; a longer one asks for the rest, a changed one asks for all", async () => {
  const read = opencodeClient.getSessionMessages;
  const take = Data.takeHistoryPage;
  const sessions = useGlobalSessionsStore.getState().entityById;
  const activeSessionIds = useGlobalSessionStatusStore.getState().activeSessionIds;
  const asked: string[] = [];
  const row = (id: string, updated: number): Session => ({
    id, title: id, directory: "/p", projectID: "p", cost: 0, time: { created: 1, updated },
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  });
  const show = (id: string, updated: number) => useGlobalSessionsStore.setState(({ entityById }) => ({ entityById: new Map([...entityById, [id, row(id, updated)]]) }));
  const taken: string[] = [];
  const pageOf = (count: number) => JSON.stringify({
    data: Array.from({ length: count }, (_, at) => ({ id: `msg_${at}`, type: "user", text: "Hello", time: { created: at + 1 } })), cursor: { next: "older" },
  });
  opencodeClient.getSessionMessages = async (id) => {
    asked.push(id);
    return { items: [], cursor: {} };
  };
  Data.takeHistoryPage = async (id) => {
    taken.push(id);
    if (id === "near failed") return null;
    if (id === "meanwhile") show(id, 2);
    return pageOf(id === "long" ? 100 : 3);
  };
  try {
    for (const id of ["short", "long", "changed", "meanwhile", "unpressed", "near", "near changed", "near failed"]) show(id, 1);
    noteHistoryPress("short");
    expect((await readHistoryWindow("short", "/p")).items.length).toBe(3);
    expect(asked).toEqual([]);
    noteHistoryPress("long");
    const whole = readHistoryWindow("long", "/p");
    expect((await readOpeningPage("long", "/p"))?.items.length).toBe(100);
    expect((await whole).items.length).toBe(0);
    noteHistoryPress("changed");
    show("changed", 2);
    await readHistoryWindow("changed", "/p");
    expect(await readOpeningPage("changed", "/p")).toBeNull();
    noteHistoryPress("meanwhile");
    await readHistoryWindow("meanwhile", "/p");
    await readHistoryWindow("unpressed", "/p");
    expect(asked).toEqual(["long", "changed", "meanwhile", "unpressed"]);

    asked.length = 0;
    taken.length = 0;
    for (const id of ["near", "near changed", "near failed"]) await readNeighbourAhead(id, async () => {});
    noteHistoryPress("near");
    expect((await readHistoryWindow("near", "/p")).items.length).toBe(3);
    expect(taken).toEqual(["near", "near changed", "near failed"]);
    show("near changed", 2);
    await readHistoryWindow("near changed", "/p");
    await readHistoryWindow("near failed", "/p");
    expect(asked).toEqual(["near changed", "near failed"]);

    asked.length = 0;
    show("near running", 1);
    await readNeighbourAhead("near running", async () => {});
    useGlobalSessionStatusStore.setState({ activeSessionIds: new Set(["near running"]) });
    await readHistoryWindow("near running", "/p");
    expect(asked).toEqual(["near running"]);

    taken.length = 0;
    noteHistoryPress("long");
    await readNeighbourAhead("long", async () => {});
    expect(taken).toEqual([]);
  } finally {
    opencodeClient.getSessionMessages = read;
    Data.takeHistoryPage = take;
    useGlobalSessionsStore.setState({ entityById: sessions });
    useGlobalSessionStatusStore.setState({ activeSessionIds });
  }
});

test("the chats beside the open one are read ahead unless the address turns it off", () => {
  expect(asksForNeighbours(null)).toBe(true);
  expect(asksForNeighbours("http://app/?session=a")).toBe(true);
  expect(asksForNeighbours("http://app/?session=a&read-neighbours=off")).toBe(false);
});
