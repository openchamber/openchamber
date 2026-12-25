import { signal } from "nsh";
import { afterEach, beforeEach, expect, test } from "nsh/test";
import type { Sessions, SessionsByDirectory } from "openchamber-native";

import { opencodeClient, type FormInfo } from "@/lib/opencode/client";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useMcpStore } from "@/stores/useMcpStore";
import { applyGlobalBlockingRequestEvents, resetGlobalBlockingRequests } from "@/sync/global-blocking-requests";

import { applyCatalogNotices } from "../../src/app/catalog-events";
import { releaseLeftFolders } from "../../src/app/folder-release";
import { bridgeSync } from "../../src/state/sync-bridge";

const { getSdkClient, releaseLocation, listPendingPermissions, listPendingForms } = opencodeClient;
const realSetTimeout = globalThis.setTimeout;
let timers: { run: () => void; ms: number }[] = [];
let released: string[] = [];
let running: string[] = [];
let forms: FormInfo[] = [];

beforeEach(() => {
  timers = [];
  released = [];
  running = [];
  forms = [];
  const client = {
    session: { active: async () => Object.fromEntries(running.map((id) => [id, { type: "running" }])), get: async () => ({ location: { directory: "/work/a" } }) },
    experimental: { job: { list: async () => [] } },
  };
  Object.assign(opencodeClient, { getSdkClient: () => client, listPendingPermissions: async () => [], listPendingForms: async () => forms, releaseLocation: async (directory: string) => { released.push(directory); } });
  Object.assign(globalThis, { setTimeout: (run: () => void, ms: number) => timers.push({ run, ms }) });
});

afterEach(() => {
  Object.assign(globalThis, { setTimeout: realSetTimeout });
  Object.assign(opencodeClient, { getSdkClient, releaseLocation, listPendingPermissions, listPendingForms });
  resetGlobalBlockingRequests();
});

const settle = async () => { for (let turn = 0; turn < 50; turn += 1) await Promise.resolve(); };

const leaveFolder = () => {
  const project = signal("/work/a");
  bridgeSync({
    sessions: signal<SessionsByDirectory>({ entries: [{ directory: "/work/a", items: [] }, { directory: "/work/b", items: [] }] }),
    live: signal<Sessions>({ items: [] }), directory: project, load: async () => undefined,
  });
  releaseLeftFolders(project, () => 0);
  timers = [];
  project.set("/work/b");
  return project;
};
const timeIsUp = async () => {
  for (const { run, ms } of timers.splice(0)) if (ms === 15 * 60_000) run();
  await settle();
};

test("a project folder is released 15 minutes after the app left it", async () => {
  leaveFolder();
  await settle();
  expect(released).toEqual([]);
  await timeIsUp();
  expect(released).toEqual(["/work/a"]);
});

test("a folder the app came back to stays loaded", async () => {
  const project = leaveFolder();
  project.set("/work/a");
  await timeIsUp();
  expect(released).toEqual(["/work/b"]);
});

test("a folder with a running session stays loaded until the session ends", async () => {
  running = ["ses_1"];
  leaveFolder();
  await timeIsUp();
  expect(released).toEqual([]);
  running = [];
  await timeIsUp();
  expect(released).toEqual(["/work/a"]);
});

test("a folder where a permission waits for its answer stays loaded", async () => {
  applyGlobalBlockingRequestEvents("/work/a", [{ type: "permission.asked", properties: { id: "per_1", sessionID: "ses_1", action: "edit", resources: [] } }]);
  leaveFolder();
  await timeIsUp();
  expect(released).toEqual([]);
});

test("a folder where a form outside any session waits for its answer stays loaded", async () => {
  forms = [{ id: "frm_1", sessionID: "global", mode: "form", fields: [] }];
  leaveFolder();
  await timeIsUp();
  expect(released).toEqual([]);
});

test("a project left through one of its worktrees is released too", async () => {
  const project = leaveFolder();
  useDirectoryStore.setState({ currentDirectory: "/work/b-tree" });
  project.set("/work/c");
  await timeIsUp();
  expect(released.sort()).toEqual(["/work/a", "/work/b"]);
});

test("a folder the server unloaded is not started again by the stop of its MCP servers", () => {
  const notice = (kind: string) => ({ kind, data: JSON.stringify({ eventLocation: { directory: "/work/a" }, server: "docs" }), parentId: null });
  useMcpStore.setState({ byDirectory: { "/work/a": {} } });
  applyCatalogNotices([notice("location.shutdown"), notice("mcp.status.changed")]);
  expect(useMcpStore.getState().byDirectory).toEqual({});
});
