import { afterEach, beforeEach, describe, expect, test } from "nsh/test";
import type { SessionEventNotice } from "openchamber-native";

import { subscribeFileTreeChanges, type FileTreeChange } from "@/lib/fileTreeChanges";
import { sessionEvents } from "@/lib/sessionEvents";

import { createFileEvents } from "../../src/state/file-events-bridge";

type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };

const event = (kind: string, data: Record<string, Json>): SessionEventNotice => ({
  kind, data: JSON.stringify({ sessionID: "ses_a", eventCreated: 1, eventLocation: { directory: "/work/app" }, ...data }),
});
const called = (id: string, name: string, input: Record<string, string>) => [
  event("session.tool.input.started", { assistantMessageID: "msg_a", id, name }),
  event("session.tool.called", { assistantMessageID: "msg_a", id, input, executed: false }),
];
const succeeded = (id: string) => event("session.tool.success", { assistantMessageID: "msg_a", id, content: [], executed: false });
const stepEnded = (files: string[]) => event("session.step.ended", {
  assistantMessageID: "msg_a", finish: "tool-calls", cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, snapshot: "snap", files,
});

describe("what an agent's work refreshes", () => {
  let changes: FileTreeChange[] = [];
  let git: string[] = [];
  let stops: (() => void)[] = [];
  beforeEach(() => {
    changes = [];
    git = [];
    stops = [subscribeFileTreeChanges((change) => changes.push(change)), sessionEvents.onGitRefreshHint(({ directory }) => git.push(directory))];
  });
  afterEach(() => stops.forEach((stop) => stop()));
  const gitRefreshed = () => new Promise<void>((resolve) => {
    const stop = sessionEvents.onGitRefreshHint(() => {
      stop();
      resolve();
    });
  });

  test("a written file names itself to the file tree and refreshes Git once", async () => {
    const events = createFileEvents();
    const refreshed = gitRefreshed();
    events.apply([...called("one", "write", { path: "src/new.ts", content: "x" }), succeeded("one"), ...called("two", "write", { path: "/work/app/b.ts" }), succeeded("two")]);
    expect(changes).toEqual([
      { directory: "/work/app", paths: ["/work/app/src/new.ts"] },
      { directory: "/work/app", paths: ["/work/app/b.ts"] },
    ]);
    await refreshed;
    expect(git).toEqual(["/work/app"]);
  });

  test("a shell tool refreshes the tree when its step ends, unless the step changed no file", () => {
    const events = createFileEvents();
    events.apply([...called("one", "bash", { command: "make" }), succeeded("one")]);
    expect(changes).toEqual([]);
    events.apply([stepEnded(["a.ts"])]);
    expect(changes).toEqual([{ directory: "/work/app" }]);
    events.apply([...called("two", "bash", { command: "ls" }), succeeded("two"), stepEnded([])]);
    expect(changes.length).toBe(1);
  });

  test("an image added to a chat or removed from it tells that chat's image list", () => {
    const changed: string[] = [];
    stops.push(sessionEvents.onImagesChanged((sessionId) => changed.push(sessionId)));
    createFileEvents().apply([
      event("session.asset.added", { asset: { id: "one", type: "image" } }),
      event("session.asset.added", { asset: { id: "two", type: "link" } }),
      event("session.asset.removed", { assetID: "one" }),
    ]);
    expect(changed).toEqual(["ses_a", "ses_a"]);
  });

  test("a tool that started before the connection refreshes everything it may have touched", () => {
    createFileEvents().apply([succeeded("unknown")]);
    expect(changes).toEqual([{ directory: "/work/app" }]);
    expect(git).toEqual(["/work/app"]);
  });

  test("a tool whose call was missed while the connection was down refreshes everything too", () => {
    createFileEvents().apply([called("one", "write", {})[0], succeeded("one")]);
    expect(changes).toEqual([{ directory: "/work/app" }]);
    expect(git).toEqual(["/work/app"]);
  });

  test("reading a file refreshes nothing, and a write after it refreshes once", async () => {
    const events = createFileEvents();
    const refreshed = gitRefreshed();
    events.apply([...called("one", "read", { path: "a.ts" }), succeeded("one")]);
    expect(changes).toEqual([]);
    events.apply([...called("two", "write", { path: "b.ts" }), succeeded("two")]);
    await refreshed;
    expect(changes).toEqual([{ directory: "/work/app", paths: ["/work/app/b.ts"] }]);
    expect(git).toEqual(["/work/app"]);
  });
});
