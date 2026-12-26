import "../../src/host/install";

import { afterEach, expect, test } from "nsh/test";

import type { ProjectActionsRunner } from "@/components/layout/useProjectActionsRunner";
import { shortcutRegistry } from "@/lib/shortcuts/registry";
import { useUIStore } from "@/stores/useUIStore";

import { paletteToggleKeys } from "../../src/app/session-switcher/palette";
import { paletteCommands, type PaletteCommandSources } from "../../src/app/session-switcher/palette-commands";

const base: PaletteCommandSources = { isMobile: false, overviewAvailable: false, directory: "/work", projectActions: null };
const ids = (sources: Partial<PaletteCommandSources> = {}) => paletteCommands({ ...base, ...sources }).map(({ id }) => id);
const calls: string[] = [];

const dev = { id: "dev", name: "Dev server", command: "bun dev", icon: "play" };
const lint = { id: "lint", name: "Lint", command: "bun lint", icon: "play" };
const runner = (status?: "running" | "stopping"): ProjectActionsRunner => ({
  available: true, actions: [dev, lint], shown: null, isLoading: false,
  observe: () => () => undefined,
  runOf: (action) => (action.id === "dev" && status ? { key: "dev", directory: "/work", actionId: "dev", tabId: "t", sessionId: "s", status } : undefined),
  select: (action) => calls.push(`select ${action.id}`),
  run: (action) => calls.push(`run ${action.id}`),
  stop: (action) => calls.push(`stop ${action.id}`),
  toggle: () => undefined,
  openSettings: () => undefined,
});

afterEach(() => { calls.length = 0; });

test("the palette lists React's web commands in React's order", () => {
  expect(ids()).toEqual([
    "new-session", "new-worktree", "new-worktree-dialog", "new-lead", "toggle-session-goal", "add-project", "toggle-sidebar", "toggle-terminal",
    "context-usage", "cycle-theme", "toggle-reasoning-traces", "open-status", "open-settings", "open-source-board", "reload-ui",
    "collapse-sessions-all", "expand-sessions-all", "pin-session", "copy-session-id", "copy-session-link", "open-multi-run", "open-archive",
    "open-notes", "open-todos", "restart-opencode", "toggle-memory-debug",
  ]);
});

test("collapsing every project from the palette opens the sidebar and runs its command", async () => {
  useUIStore.getState().setSidebarOpen(false);
  const stop = shortcutRegistry.register("collapse_sessions_all", () => { calls.push("collapse"); });
  paletteCommands(base).find(({ id }) => id === "collapse-sessions-all")?.onSelect();
  await Promise.resolve();
  stop();
  expect(useUIStore.getState().isSidebarOpen).toBe(true);
  expect(calls).toEqual(["collapse"]);
});

test("a project's actions can be run from the palette, a running one stopped, and one that is stopping is left out", () => {
  const idle = paletteCommands({ ...base, projectActions: runner() });
  expect(idle.slice(-3).map(({ id }) => id)).toEqual(["open-project-actions", "project-action:dev", "project-action:lint"]);
  idle.at(-1)?.onSelect();
  paletteCommands({ ...base, projectActions: runner("running") }).at(-2)?.onSelect();
  expect(calls).toEqual(["select lint", "run lint", "stop dev"]);
  expect(ids({ projectActions: runner("stopping") })).not.toContain("project-action:dev");
});

test("the palette leaves its own key to the shortcut that closes it, and keeps Ctrl+P for the list on a Mac", () => {
  expect(paletteToggleKeys(undefined, false)).toEqual(["ctrl+p"]);
  expect(paletteToggleKeys(undefined, true)).toEqual(["cmd+p"]);
  expect(paletteToggleKeys({ open_command_palette: "mod+k x" }, false)).toEqual([]);
});
