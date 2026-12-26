import { mount, signal, Storage, Text, View } from "nsh";

import { usePaletteShortcuts } from "@/hooks/usePaletteShortcuts";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { FindInFilesHost } from "../../src/app/files/find-in-files";
import { GlobalShortcuts } from "../../src/app/shell/global-shortcuts";
import { ShortcutBridge } from "../../src/host/shortcut-bridge";
import { select } from "../../src/state/bind";
import { useHook } from "../../src/state/hooks/use-hook";
import { EngineLayer } from "../../src/web/page/start/engine-part";
import { DIRECTORY, FILE, REQUESTS_KEY } from "./find-in-files-keys";
import { installScreenProviders } from "./screen-providers";

const requests: string[] = [];
const nativeFetch = globalThis.fetch;
const json = (text: string, status = 200) => new Response(text, { status, headers: { "content-type": "application/json" } });

globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.includes("/api/")) return nativeFetch(input, init);
  const { pathname, searchParams } = new URL(url, "http://stand.invalid");
  const target = searchParams.get("path") ?? "";
  if (pathname === "/api/fs/find-in-files") {
    const query = searchParams.get("query") ?? "";
    requests.push([query, searchParams.get("regex"), searchParams.get("includeHidden"), searchParams.get("respectGitignore"), searchParams.get("limit")].join(":"));
    void Storage.setItem(REQUESTS_KEY, JSON.stringify(requests));
    if (query === "(") return json(JSON.stringify({ error: "unclosed group", reason: "invalid-pattern" }), 400);
    const found = query === "needle" || query === "gone";
    const path = query === "gone" ? `${DIRECTORY}/gone.ts` : FILE;
    return json(JSON.stringify({ matches: found ? [{ path, relativePath: path.slice(DIRECTORY.length + 1), line: 120, column: 7, text: `const ${query} = 1;`, ranges: [[6, 6 + query.length]], cutStart: false }] : [], stopped: null }));
  }
  if (pathname === "/api/fs/stat" && target === FILE) return json(JSON.stringify({ path: FILE, isFile: true, size: 20, mtimeMs: 1 }));
  if (pathname === "/api/fs/read" && target === FILE) return new Response("const needle = 1;\n", { status: 200 });
  return json(JSON.stringify({ error: "File not found" }), 404);
};

installScreenProviders(DIRECTORY);
useProjectsStore.setState({ projects: [{ id: "p1", path: DIRECTORY, label: "Repo" }], activeProjectId: "p1" });
useSessionUIStore.setState({ currentSessionId: "ses_find", currentSessionDirectory: DIRECTORY });
useUIStore.setState({ contextPanelByDirectory: {}, isFileContentSearchOpen: false, isMobile: false, shortcutOverrides: {} });

const timesMade = signal(0);

function CountsWhenMade() {
  timesMade.update((count) => count + 1);
  return null;
}

function App() {
  useHook(() => usePaletteShortcuts());
  const target = select(useUIStore, (state) => {
    const tab = state.contextPanelByDirectory[normalizeContextPanelDirectoryKey(DIRECTORY)]?.tabs.find((entry) => entry.mode === "file");
    const at = state.pendingFileNavigation;
    return `${tab?.targetPath ?? "none"} ${at ? `${at.line}:${at.column}` : "nowhere"}`;
  });
  return (
    <View class="h-full w-full bg-background">
      <ShortcutBridge />
      <GlobalShortcuts />
      <Text testID="times-made">{`made ${timesMade()}`}</Text>
      <EngineLayer>
        {() => <><CountsWhenMade /><FindInFilesHost /></>}
        {() => target() === "none nowhere" ? <Text testID="target">none nowhere</Text> : <Text testID="target">{target()}</Text>}
      </EngineLayer>
    </View>
  );
}

mount(App);
