import "../../src/host/install";

import { Storage, Text, View, mount, signal } from "nsh";
import type { SessionRow, Sessions, SessionsByDirectory } from "openchamber-native";

import { useAgentStatusLabel } from "@/hooks/useAgentStatusLabel";
import { useI18n } from "@/lib/i18n";
import { useComposerGitStatus } from "@/components/chat/composer/input/useComposerGitStatus";
import { useIsVSCodeRuntime, useRuntimeAPIs } from "@/hooks/useRuntimeAPIs";
import { useGitStore } from "@/stores/useGitStore";
import { useThemeSystem } from "@/contexts/useThemeSystem";
import { deliverOwnerOpenchamberControlEvent, followOwnerOpenchamberControlStream } from "@/lib/ownerControlStream";
import { settingsClientId } from "@/lib/settings/surface";
import { getDefaultTheme } from "@/lib/theme/themes";
import type { Theme } from "@/types/theme";
import { useUIStore } from "@/stores/useUIStore";
import { writeThemePreferencesForRuntime } from "@/contexts/theme-storage";
import { switchRuntimeEndpoint } from "../../src/state/runtime-switch";
import { useZoneProjectNames } from "@/components/session/sidebar/sessions/useZoneProjectNames";
import { useSession, useSessions, useSessionStatus } from "@/sync/sync-context";
import { useHook } from "../../src/state/hooks/use-hook";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { bridgeRuntimeAPIs } from "../../src/state/runtime-apis-bridge";
import { bridgeThemes } from "../../src/state/theme-bridge";
import { bridgeSettings } from "../../src/state/settings-bridge";
import { bridgeSync } from "../../src/state/sync-bridge";
import { setLocale, t as nativeT } from "../../src/lib/i18n";
import { RUNS_KEY } from "./bridges-keys";

const runs: Record<string, number> = {};
const requests: string[] = [];

function ran(name: string) {
  runs[name] = (runs[name] ?? 0) + 1;
  void Storage.setItem(RUNS_KEY, JSON.stringify({ runs, requests }));
}

const DIRECTORY = "/work/app";

const row = (id: string, title: string, busy = false, archived: number | null = null): SessionRow => ({
  id,
  title,
  updated: 1_700_000_000_000,
  busy,
  parentId: null,
  projectId: "project-app",
  directory: DIRECTORY,
  created: 1_699_000_000_000,
  idle: null,
  viewed: null,
  archived,
  agent: "build",
  cost: 0,
});

const sessions = signal<SessionsByDirectory>({ entries: [{ directory: DIRECTORY, items: [row("s1", "First"), row("s2", "Second")], cursor: null }] });
const directory = signal(DIRECTORY);
const live = signal<Sessions>({ items: [], loaded: true });
let projectCount = 1;
type RemoteSettings = { diffLayoutPreference?: string; useSystemTheme?: boolean; themeVariant?: string; themeId?: string; darkThemeId?: string };
let remote: RemoteSettings = {};
const remoteThemes: Theme[] = [];

const project = (index: number) => ({ id: `p${index}`, path: `/work/p${index}`, addedAt: index, lastOpenedAt: index });

// The route bridge carries packages/ui's relative requests to the server; here a stand-in answers the one route the settings read uses, so the read is packages/ui's own code end to end.
const nativeFetch = globalThis.fetch;

globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.includes("/api/") || url.includes("/api/session/s1/message")) return nativeFetch(input, init);
  requests.push(url.replace(/^https?:\/\/[^/]+/, ""));
  ran("request");
  if (url.includes("/api/git/project")) {
    // SAFETY: packages/ui's project overview read posts a JSON body with the directories it asks about.
    const { directories } = JSON.parse(String(init?.body ?? "{}")) as { directories?: string[] };
    return new Response(JSON.stringify({ projects: (directories ?? []).map((directory) => ({ directory, isGitRepository: true, root: directory, worktrees: [] })) }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }
  if (url.includes("/api/git/status")) {
    return new Response(JSON.stringify({ current: "main", tracking: null, ahead: 0, behind: 0, files: [], isClean: true }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }
  if (url.includes("/api/config/settings")) {
    return new Response(JSON.stringify({ projects: Array.from({ length: projectCount }, (_, index) => project(index + 1)), activeProjectId: "p1", ...remote }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }
  if (url.includes("/api/config/themes")) {
    if (remoteThemes.length === 0) return new Response("{}", { status: 503 });
    return new Response(JSON.stringify({ themes: remoteThemes }), { status: 200, headers: { "content-type": "application/json" } });
  }
  return new Response("{}", { status: 404, headers: { "content-type": "application/json" } });
};

const loads = signal<string[]>([]);
const reads = signal("");
const routeProbe = signal("");

async function probeRoute() {
  switchRuntimeEndpoint({ apiBaseUrl: "https://host.example/old" });
  await nativeFetch(new URL("https://host.example/old/api/route-probe"));
  switchRuntimeEndpoint({ apiBaseUrl: "https://host.example/new" });
  const input = new URL("https://host.example/new/api/route-probe");
  const attempts = [nativeFetch("/api/route-probe"), nativeFetch(input)];
  const result = await Promise.allSettled(attempts);
  routeProbe.set(result.map(({ status }) => status).join(","));
}

async function probeAbort() {
  const controller = new AbortController();
  const sent = nativeFetch("/api/abort-probe", { method: "POST", body: "payload", signal: controller.signal });
  controller.abort();
  await sent.then(() => routeProbe.set("sent"), (error: Error) => routeProbe.set(error.name));
}

bridgeI18n();
const runtimeAPIs = bridgeRuntimeAPIs();
const themeRevision = signal(0);
const themeSystem = bridgeThemes(themeRevision);
const runtime = bridgeSync({ sessions, live, directory, load: async (target) => void loads.update((list) => [...list, target]) });
followOwnerOpenchamberControlStream();
bridgeSettings();

const announceSettings = (client: string) => deliverOwnerOpenchamberControlEvent({
  type: "openchamber:settings-changed",
  properties: { source: "preferences", changedKeys: ["projects"], client },
});

const orchid: Theme = { ...getDefaultTheme(true), metadata: { ...getDefaultTheme(true).metadata, id: "orchid-dark", name: "Orchid" } };

function Button(props: { id: string; onPress: () => void }) {
  return (
    <View testID={props.id} role="button" accessibilityLabel={props.id} onPress={props.onPress}>
      <Text>{props.id}</Text>
    </View>
  );
}

function Show(props: { id: string; read: () => string }) {
  return <Text testID={props.id}>{props.read()}</Text>;
}

function Hosts() {
  const title = useHook(() => {
    ran("i18n-t");
    return useI18n().t("common.language.english");
  });
  const status = useHook(() => {
    ran("i18n-status");
    return useAgentStatusLabel({ key: "chat.agentStatus.thinking" }) ?? "";
  });
  const count = useHook(() => {
    ran("sync-list");
    return useSessions(DIRECTORY).length;
  });
  const busy = useHook(() => {
    ran("sync-status");
    return useSessionStatus("s1", DIRECTORY)?.type ?? "none";
  });
  const second = useHook(() => {
    ran("sync-session");
    return useSession("s2", DIRECTORY)?.title ?? "none";
  });
  const archived = useHook(() => String(useSession("s2", DIRECTORY)?.time.archived ?? "none"));
  const older = useHook(() => useSession("s0", DIRECTORY)?.title ?? "none");
  const tokens = useHook(() => String(useSession("s2", DIRECTORY)?.tokens.input ?? "none"));
  const zones = useHook(() => {
    ran("projects");
    return useZoneProjectNames();
  });
  const theme = useHook(() => {
    ran("theme");
    const system = useThemeSystem();
    return `${system.themeMode}:${system.currentTheme.metadata.id}`;
  });
  const diffLayout = useHook(() => useUIStore((state) => state.diffLayoutPreference));
  const branch = useHook(() => {
    ran("git");
    useComposerGitStatus(DIRECTORY, useRuntimeAPIs().git);
    return useGitStore((state) => state.directories.get(DIRECTORY)?.status?.current ?? "none");
  });
  const vscode = useHook(() => {
    ran("runtime");
    return useIsVSCodeRuntime();
  });
  return (
    <View>
      <Show id="theme" read={theme} />
      <Show id="diff-layout" read={diffLayout} />
      <Show id="branch" read={branch} />
      <Show id="vscode" read={() => String(vscode())} />
      <Show id="title" read={title} />
      <Show id="status" read={status} />
      <Show id="count" read={() => String(count())} />
      <Show id="busy" read={busy} />
      <Show id="second" read={second} />
      <Show id="tokens" read={tokens} />
      <Show id="archived" read={archived} />
      <Show id="older" read={older} />
      <Show id="zones" read={() => String(zones())} />
    </View>
  );
}

const replace = (items: SessionRow[]) => sessions.set({ entries: [{ directory: DIRECTORY, items, cursor: null }] });

mount(() => (
  <View>
    <Hosts />
    <Button id="locale-uk" onPress={() => void setLocale("uk")} />
    <Button id="busy-s1" onPress={() => replace([row("s1", "First", true), row("s2", "Second")])} />
    <Button id="rename-s2" onPress={() => replace([row("s1", "First"), row("s2", "Renamed")])} />
    <Button id="add-s3" onPress={() => replace([row("s1", "First"), row("s2", "Second"), row("s3", "Third")])} />
    <Button id="live-busy-s1" onPress={() => live.set({ items: [{ id: "s1", title: "First", updated: 1_700_000_000_000, busy: true, parentId: null, projectId: "project-app", directory: DIRECTORY, created: 1_699_000_000_000, idle: null, viewed: null, archived: null, agent: "build", cost: 0 }], loaded: true })} />
    <Button id="load-s1" onPress={() => void runtime.messageLoader.loadComplete({ directory: DIRECTORY, sessionID: "s1" }).then(() => reads.set("complete"), (error: Error) => reads.set(`failed: ${error.message}`))} />
    <Text testID="message-read">{() => reads()}</Text>
    <Text testID="location-origin">{() => location.origin}</Text>
    <Text testID="files-download">{runtimeAPIs.files.downloadFile ? "offered" : "absent"}</Text>
    <Text testID="files-read">{runtimeAPIs.files.readFile ? "offered" : "absent"}</Text>
    <Text testID="route-probe">{routeProbe()}</Text>
    <Button id="probe-route" onPress={() => void probeRoute().catch((error: Error) => routeProbe.set(error.message))} />
    <Button id="probe-abort" onPress={() => void probeAbort()} />
    <Button id="switch-runtime" onPress={() => {
      writeThemePreferencesForRuntime("http://runtime-b.example", { themeMode: "dark", lightThemeId: "openchamber-light", darkThemeId: "openchamber-dark" });
      switchRuntimeEndpoint({ apiBaseUrl: "http://runtime-b.example", runtimeKey: "http://runtime-b.example" });
    }} />
    <Button id="theme-dark" onPress={() => themeSystem.setThemeMode("dark")} />
    <Button id="enrich-s2" onPress={() => runtime.childStores.getChild(DIRECTORY)?.setState((state) => ({ session: state.session.map((session) => (session.id === "s2" ? { ...session, tokens: { ...session.tokens, input: 42 } } : session)) }))} />
    <Button id="archive-s2" onPress={() => replace([row("s1", "First"), row("s2", "Second", false, 1_700_000_500_000)])} />
    <Button id="open-older" onPress={() => runtime.childStores.getChild(DIRECTORY)?.setState((state) => ({ session: [{ ...state.session[0], id: "s0", title: "Older" }, ...state.session] }))} />
    <Button id="reversed" onPress={() => replace([row("s2", "Second"), row("s1", "First")])} />
    <Button id="same" onPress={() => replace([row("s1", "First"), row("s2", "Second")])} />
    <Button id="settings-changed" onPress={() => { projectCount = 2; announceSettings("another-window"); }} />
    <Button id="remote-diff-layout" onPress={() => { remote = { diffLayoutPreference: "side-by-side" }; announceSettings("another-window"); }} />
    <Button id="own-settings-changed" onPress={() => { projectCount = 2; announceSettings(settingsClientId); }} />
    <Button id="remote-custom-theme" onPress={() => {
      remote = { useSystemTheme: false, themeVariant: "dark", themeId: "orchid-dark", darkThemeId: "orchid-dark" };
      announceSettings("another-window");
    }} />
    <Button id="theme-file" onPress={() => { remoteThemes.push(orchid); themeRevision.update((value) => value + 1); }} />
    <Text testID="loads">{() => loads().join(",")}</Text>
    <Text testID="native-title">{() => nativeT("common.language.english")}</Text>
  </View>
));
