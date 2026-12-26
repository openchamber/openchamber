import "../../src/host/install";

import { host, mount, Storage, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { z } from "zod";

import { useSessionUIStore } from "@/sync/session-ui-store";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";

import { ContextPanelScreen } from "../../src/app/context-panel";
import { AppShell } from "../../src/app/shell";
import { FilesScreen } from "../../src/app/files";
import type { FilesScreenFiles } from "../../src/app/files";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { bridgeRuntimeAPIs } from "../../src/state/runtime-apis-bridge";
import { bridgeSync } from "../../src/state/sync-bridge";
import { bridgeThemes } from "../../src/state/theme-bridge";
import { CALLS_KEY, DIRECTORY, FILE, FILE_TEXT } from "./files-keys";

const calls: string[] = [];
const call = (entry: string) => {
  calls.push(entry);
  void Storage.setItem(CALLS_KEY, JSON.stringify(calls));
};

const SECOND_FILE = `${DIRECTORY}/notes.md`;
const SOURCE_FILE = `${DIRECTORY}/src/main.ts`;
const SOURCE_TEXT = host.params.surface === "symbols"
  ? "export function first() {}\n\nexport function second() {}\n"
  : "export const main = 1;\n";
// A folder opened as a file: reading it fails as the server fails it, and the phone's Files view goes back to its tree, as React's does.
const FOLDER = `${DIRECTORY}/src`;
const EISDIR = "EISDIR: illegal operation on a directory, read";
const CLIP = `${DIRECTORY}/clip.mp4`;
const nativeFetch = globalThis.fetch;
const json = (text: string, status = 200) => new Response(text, { status, headers: { "content-type": "application/json" } });

// A stand-in server behind packages/web's own files API, which the editor reads and saves through as React's FilesView does.
globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.endsWith("/auth/url-token")) {
    call("url-token");
    return json(JSON.stringify({ token: `stand-${calls.length}`, expiresAt: Date.now() + 600_000 }));
  }
  if (!url.includes("/api/")) return nativeFetch(input, init);
  const parsed = new URL(url, "http://stand.invalid");
  const target = parsed.searchParams.get("path") ?? "";
  if (parsed.pathname === "/api/fs/read") {
    call(`read:${target}`);
    if (target === FILE || target === SECOND_FILE) return new Response(FILE_TEXT, { status: 200 });
    if (target === SOURCE_FILE) return new Response(SOURCE_TEXT, { status: 200 });
    if (target === FOLDER) return json(JSON.stringify({ error: EISDIR }), 500);
    return json(JSON.stringify({ error: "missing" }), 404);
  }
  if (parsed.pathname === "/api/fs/list") return json(JSON.stringify({ path: target, entries: target === DIRECTORY ? ROOT_ENTRIES : [] }));
  if (parsed.pathname === "/api/fs/stat") {
    const known = target === FILE || target === SECOND_FILE || target === SOURCE_FILE || target === CLIP;
    return json(JSON.stringify({ path: target, isFile: known, size: target === SOURCE_FILE ? SOURCE_TEXT.length : FILE_TEXT.length, mtimeMs: 1 }));
  }
  if (parsed.pathname === "/api/git/file-diff" && target === "src/main.ts") {
    call(`git-baseline:${target}`);
    return json(JSON.stringify({ path: target, original: "export const main = 0;\n", modified: SOURCE_TEXT, isBinary: false }));
  }
  if (parsed.pathname === "/api/fs/create") {
    const created = z.object({ path: z.string() }).parse(JSON.parse(String(init?.body ?? "{}")));
    call(`create:${created.path}`);
    return json(JSON.stringify({ success: true, path: created.path }));
  }
  if (parsed.pathname === "/api/fs/write") {
    call(`save:${String(init?.body ?? "")}`);
    return json(JSON.stringify({ success: true, path: FILE }));
  }
  return json(JSON.stringify({ error: "not in the stand" }), 404);
};

bridgeI18n();
bridgeRuntimeAPIs();
bridgeThemes();

const ROOT_ENTRIES = [
  { name: "README.md", path: `${DIRECTORY}/README.md`, isDirectory: false },
  { name: "notes.md", path: SECOND_FILE, isDirectory: false },
  { name: "src", path: `${DIRECTORY}/src`, isDirectory: true },
  { name: ".env", path: `${DIRECTORY}/.env`, isDirectory: false },
  { name: "node_modules", path: `${DIRECTORY}/node_modules`, isDirectory: true },
];

const failRoot = host.params.list === "fail";
const files: FilesScreenFiles = {
  async listDirectory(path, options) {
    call(`list:${path}:${options?.respectGitignore === true}`);
    if (failRoot) throw new Error("permission denied");
    if (path === `${DIRECTORY}/src`) return { directory: path, entries: [{ name: "main.ts", path: `${DIRECTORY}/src/main.ts`, isDirectory: false }] };
    return { directory: path, entries: path === DIRECTORY ? ROOT_ENTRIES : [] };
  },
  async readFile(path) {
    if (path === FILE || path === SECOND_FILE) return { path, content: FILE_TEXT };
    if (path === SOURCE_FILE) return { path, content: SOURCE_TEXT };
    if (path === FOLDER) throw new Error(EISDIR);
    throw new Error("not found");
  },
  async uploadFile(path) {
    call(`upload:${path}`);
    return { success: true, path };
  },
  async searchContents({ directory, query, regex, includeHidden, respectGitignore }) {
    call(`search:${directory}:${query}:${regex}:${includeHidden === true}:${respectGitignore === true}`);
    return {
      status: "ok",
      matches: [{ path: FILE, relativePath: "README.md", line: 3, column: 1, text: `${query} here`, ranges: [[0, query.length]], cutStart: false }],
      stopped: null,
    };
  },
  async writeFile(path) {
    call(`write:${path}`);
    return { success: true, path };
  },
};

const ui = useUIStore.getState();
const key = normalizeContextPanelDirectoryKey(DIRECTORY);
useUIStore.setState({ contextPanelByDirectory: {}, contextSurfaceZones: {}, contextEditorTreeVisible: true, contextEditorVisible: true, fileTreeSide: "right" });
const popOut = host.params.surface === "pop-out";
if (popOut) {
  bridgeSync({ directory: () => DIRECTORY, sessions: () => ({ entries: [] }), live: () => ({ loaded: true, items: [] }), load: async () => {} });
  useSessionUIStore.setState({ currentSessionId: "ses_files", currentSessionDirectory: DIRECTORY });
  useUIStore.setState({ contextSurfaceZones: { file: "bottom" }, isMobile: false, overviewFeatureAvailable: true });
  ui.openContextPanelTab(key, { mode: "file", targetPath: null });
  host.on("open-overview", () => ui.setOverviewOpen(true));
} else if (host.params.surface === "editor") ui.openContextFile(key, FILE);
else if (host.params.surface === "source" || host.params.surface === "symbols") ui.openContextFile(key, SOURCE_FILE);
else if (host.params.surface === "media") ui.openContextFile(key, CLIP);
else if (host.params.surface === "folder") ui.openContextFile(key, FOLDER);
else ui.openContextPanelTab(key, { mode: "file", targetPath: null });
host.on("editor-settings", () => useUIStore.setState({ editorFontSize: 20, fileEditorWrapLines: true }));
// A new shortcut overrides object changes nothing the editor shows, but reruns the Files view's hooks.
host.on("rerun-hooks", () => useUIStore.setState({ shortcutOverrides: { ...useUIStore.getState().shortcutOverrides } }));

mount(() => popOut ? (
  <Window id="main">
    {() => <AppShell testID="shell" center={<Text testID="shell-fixture-chat">Chat</Text>} contextPanels={(panel) => (
      <ContextPanelScreen
        testID={`${panel.variant ? "detached" : "docked"}-${panel.zone}`}
        zone={panel.zone}
        variant={panel.variant}
        detached={panel.detached}
        files={<FilesScreen testID={panel.variant ? "detached-files" : "docked-files"} directory={DIRECTORY} files={files} inContextWindow={Boolean(panel.variant)} />}
      />
    )} />}
  </Window>
) : (
  <View class="relative h-[800px] w-[900px] max-w-full bg-background">
    <FilesScreen testID="files" directory={DIRECTORY} files={files} />
  </View>
));
