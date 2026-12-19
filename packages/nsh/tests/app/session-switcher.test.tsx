import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import type { Session } from "@/lib/opencode/model";

import { paletteGroups, type PaletteSources } from "../../src/app/session-switcher/palette";
import { buildSwitcherItems, findSwitcherItemAncestorIds } from "../../src/app/session-switcher/switcher-items";
import { switcherStatusById } from "../../src/app/session-switcher/switcher-status";
import { BRANCH, CALLS_KEY, DIRECTORY, PROJECT_LABEL, ROOT_TITLE, SECOND_TITLE } from "./session-switcher-keys";

const openApp = () => open("./session-switcher-app.tsx", { platform: "macos", width: 1000, height: 800 });
const calls = (app: App): string[] => JSON.parse(app.storage()[CALLS_KEY] ?? "[]");

const session = (id: string, title: string, updated: number, extra: Partial<Session> = {}): Session => ({
  id, title, projectID: "oc", directory: DIRECTORY, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: updated, updated },
  ...extra,
});
const PROJECTS = [{ id: "p1", path: DIRECTORY, label: PROJECT_LABEL }];

describe("session switcher rows", () => {
  test("roots come newest first with their children, project and live branch; sessions outside every project stay out", () => {
    const items = buildSwitcherItems({
      activeSessions: [
        session("old", "Old", 10),
        session("new", "New", 30),
        session("kid", "Kid", 20, { parentID: "new" }),
        session("away", "Away", 40, { directory: "/elsewhere" }),
      ],
      projects: PROJECTS,
      availableWorktreesByProject: new Map(),
      branches: new Map([[DIRECTORY, BRANCH]]),
      currentSessionId: "kid",
    });
    expect(items.map((item) => item.node.session.id)).toEqual(["new", "old"]);
    expect(items[0].node.children.map((child) => child.session.id)).toEqual(["kid"]);
    expect(items[0].secondaryMeta).toEqual({ projectLabel: PROJECT_LABEL, branchLabel: BRANCH });
    expect(findSwitcherItemAncestorIds(items, "kid")).toEqual(["new"]);
  });

  test("a working child marks its parent as running a subagent; an unseen turn marks a root unread", () => {
    const root = session("r", "Root", 30, { time: { created: 1, updated: 30, idle: 30, viewed: 10 } });
    const child = session("c", "Child", 20, { parentID: "r" });
    const status = switcherStatusById([root, child], { busy: new Set(["c"]), parentById: new Map([["c", "r"]]) });
    expect(status.get("c")?.activity).toBe("running");
    expect(status.get("r")?.activity).toBe("subagent");
    expect(status.get("r")?.unread).toBe(true);
    expect(status.get("c")?.unread).toBe(false);
  });
});

describe("command palette groups", () => {
  const selected: string[] = [];
  const sources: PaletteSources = {
    commands: [
      { id: "open-settings", title: "Open settings", icon: "settings-3", onSelect: () => selected.push("open-settings") },
      { id: "open-archive", title: "Open archive", icon: "archive", secondary: true, onSelect: () => selected.push("open-archive") },
    ],
    settingsPages: [],
    activeSessions: [session("s1", ROOT_TITLE, 30), session("s3", SECOND_TITLE, 20)],
    archivedSessions: [],
    projects: PROJECTS,
    pinnedSessionIds: new Set(),
    sessionOrderRanks: new Map(),
    availableWorktreesByProject: new Map(),
    worktreeMetadata: new Map(),
    branches: new Map(),
    shortcutOverrides: undefined,
    directory: DIRECTORY,
    contextPanel: undefined,
    openSession: (value) => selected.push(`session:${value.id}`),
    openSettingsPage: (slug) => selected.push(`settings:${slug}`),
    openProject: (project) => selected.push(`project:${project.id}`),
    openFile: (path) => selected.push(`file:${path}`),
  };

  test("without a query: recent sessions and the primary commands only", () => {
    const groups = paletteGroups(sources, "");
    expect(groups.sessions?.map((entry) => entry.id)).toEqual(["session:s1", "session:s3"]);
    expect(groups.commands?.map((entry) => entry.id)).toEqual(["open-settings"]);
  });

  test("a query ranks sessions, secondary commands and projects, and each entry runs its action", () => {
    const groups = paletteGroups(sources, "archive");
    expect(groups.commands?.map((entry) => entry.id)).toEqual(["open-archive"]);
    groups.commands?.[0].select();
    const alpha = paletteGroups(sources, "alpha");
    expect(alpha.projects?.map((entry) => entry.id)).toEqual(["project:p1"]);
    expect(alpha.sessions?.map((entry) => entry.id)).toContain("session:s3");
    alpha.projects?.[0].select();
    alpha.sessions?.[0].select();
    expect(selected).toContain("open-archive");
    expect(selected).toContain("project:p1");
    expect(selected.some((entry) => entry.startsWith("session:"))).toBe(true);
  });
});

describe("mounted switchers and palette", () => {
  test("the mobile switcher lists the store's sessions with project and branch, and a pick selects, reports and closes", async () => {
    const app = await openApp();
    await app.press("id:open-mobile");
    await app.waitFor("id:mob-row-0");
    expect(app.texts()).toContain(ROOT_TITLE);
    expect(app.texts()).toContain(SECOND_TITLE);
    expect(app.texts()).toContain(`${PROJECT_LABEL} · ${BRANCH}`);
    await app.press("id:mob-row-0");
    expect(calls(app)).toContain(`select:s1:${DIRECTORY}`);
    expect(calls(app)).toContain("picked:s1");
    expect(calls(app)).toContain("mob-closed");
  });

  test("the desktop dropdown shows the working subagent on its parent and starts a draft from its first row", async () => {
    const app = await openApp();
    await app.press("id:desk-trigger");
    await app.waitFor("id:desk-s1");
    expect(app.count("id:desk-s1-activity")).toBe(1);
    await app.press("id:desk-new-session");
    expect(calls(app)).toContain("draft:");
    expect(calls(app)).toContain("desk-closed");
  });

  test("the palette opens from the UI store, lists sessions and commands, and runs the picked one through the stores", async () => {
    const app = await openApp();
    await app.press("id:open-palette");
    await app.waitFor("id:omni-new-session");
    expect(app.count("id:omni-session:s1")).toBe(1);
    await app.press("id:omni-session:s3");
    expect(calls(app)).toContain("palette:false");
    expect(calls(app)).toContain("palette-closed");
    expect(calls(app)).toContain(`select:s3:${DIRECTORY}`);
  });

  test("the palette's settings command opens settings through the UI store", async () => {
    const app = await openApp();
    await app.press("id:open-palette");
    await app.waitFor("id:omni-open-settings");
    await app.press("id:omni-open-settings");
    expect(calls(app)).toContain("settings:true");
  });
});
