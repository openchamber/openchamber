import { signal } from "nsh";
import { afterEach, expect, test } from "nsh/test";
import type { SessionRow, Sessions, SessionsByDirectory } from "openchamber-native";

import { computeRollup } from "@/components/chat/work-status/useSubagentCostRollup";
import type { Session } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { flushPendingSessionWrites, persistSessions, readDirCache } from "@/sync/persist-cache";
import { readSessionCostTree } from "@/sync/session-event-router";
import { getAllSyncSessionMap, getDirectoryState, getSyncSessionDirectory } from "@/sync/sync-refs";

import { shownCost } from "../../src/app/chat/work-status-sections";
import { sessionStartedAt } from "../../src/state/session-records";
import { bridgeSync } from "../../src/state/sync-bridge";

const DIRECTORY = "/work/app";
const row = (id: string, cost: number, parentId?: string): SessionRow => ({
  id, projectId: "p", directory: DIRECTORY, title: id, created: 1_000, updated: 2_000, archived: null, parentId, cost, busy: false,
});
const heard = (id: string, input: number): Session => ({
  id, projectID: "p", directory: DIRECTORY, title: id, cost: 0, time: { created: 1_000, updated: 2_000 },
  tokens: { input, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
});

afterEach(() => useGlobalSessionsStore.getState().resetForRuntimeSwitch());

const bridge = (items: SessionRow[]) => {
  const sessions = signal<SessionsByDirectory>({ entries: [{ directory: DIRECTORY, items }] });
  const { childStores } = bridgeSync({ sessions, live: signal<Sessions>({ items }), directory: () => DIRECTORY, load: async () => undefined });
  const held = () => childStores.children.get(DIRECTORY)?.getState().session ?? [];
  return { sessions, held };
};

test("a mirrored session takes its tokens from the server's records, before and after it is mirrored", () => {
  useGlobalSessionsStore.getState().upsertSessions([heard("known", 700)]);
  const { held } = bridge([row("known", 1), row("later", 1)]);
  const tokens = (id: string) => held().find((session) => session.id === id)?.tokens.input;
  expect(tokens("known")).toBe(700);
  expect(tokens("later")).toBe(0);
  useGlobalSessionsStore.getState().upsertSessions([heard("later", 900)]);
  expect(tokens("later")).toBe(900);
});

test("a subagent's start is known once its record loads with its parent's children", () => {
  const { sessions } = bridge([row("root", 1)]);
  expect(sessionStartedAt("child")).toBeUndefined();
  sessions.set({ entries: [{ directory: DIRECTORY, items: [row("root", 1), row("child", 1, "root")] }] });
  expect(sessionStartedAt("child")).toBe(1_000);
});

test("the card's cost adds the subagents, and is hidden while one of them has no known cost", () => {
  const { held } = bridge([row("root", 0.5), row("child", 0.25, "root")]);
  const rollup = (sessions: Session[]) =>
    computeRollup(readSessionCostTree(useGlobalSessionsStore.getState(), new Map(), [[DIRECTORY, sessions]]), "root");
  expect(shownCost(rollup(held()), true, 0.5)).toMatchObject({ totalCost: 0.75, subagentCost: 0.25, subagentCount: 1 });
  const unknown = held().map((session) => session.id === "child" ? { ...session, cost: undefined } : session);
  expect(shownCost(rollup(unknown), true, 0.5).totalCost).toBeNull();
  expect(shownCost(rollup([]), false, 0.5)).toMatchObject({ totalCost: 0.5, subagentCount: 0 });
});

test("a mirrored session carries its metadata, follows a later change of it and drops it once cleared", () => {
  const run = (title: string) => JSON.stringify({ openchamber: { multirun: { title } } });
  const { sessions, held } = bridge([{ ...row("lane", 1), metadata: run("Before") }]);
  const lane = () => held().find((session) => session.id === "lane");
  expect(lane()?.metadata).toEqual({ openchamber: { multirun: { title: "Before" } } });
  sessions.set({ entries: [{ directory: DIRECTORY, items: [{ ...row("lane", 1), metadata: run("After") }] }] });
  expect(lane()?.metadata).toEqual({ openchamber: { multirun: { title: "After" } } });
  sessions.set({ entries: [{ directory: DIRECTORY, items: [row("lane", 1)] }] });
  expect(lane()?.metadata).toBeUndefined();
});

test("shared code reads the mirrored sessions, and a session deleted while the app was closed stays gone", () => {
  const saved = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
    removeItem: (key: string) => saved.delete(key),
  } });
  persistSessions(DIRECTORY, [heard("deleted", 1)]);
  flushPendingSessionWrites();
  expect(readDirCache(DIRECTORY).sessions?.map(({ id }) => id)).toEqual(["deleted"]);
  bridge([row("root", 1)]);
  expect([...getAllSyncSessionMap().keys()]).toEqual(["root"]);
  expect(getSyncSessionDirectory("root")).toBe(DIRECTORY);
  expect(getDirectoryState()?.session.map(({ id }) => id)).toEqual(["root"]);
});
