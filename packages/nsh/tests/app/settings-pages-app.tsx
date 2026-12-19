import "../../src/host/install";

import { mount, signal, Storage, Text, View } from "nsh";

import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { GitIdentityProfile } from "@/lib/api/git-identity";
import type { RuntimeAPIs } from "@/lib/api/types";
import { useConfigStore } from "@/stores/useConfigStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { SETTINGS_PAGES } from "../../src/app/settings-pages";
import { createGitIdentities } from "../../src/app/settings-pages/git-identities";
import { bridgeI18n } from "../../src/state/i18n-bridge";

bridgeI18n();

const DIRECTORY = "/work/app";
const RECORD_KEY = "settings-pages.record";

type SettingsPagesRecord = { gitCalls: string[]; loadProviders: { directory: string | null | undefined; source: string | undefined }[]; behaviorRequests: string[] };
const record: SettingsPagesRecord = {
  gitCalls: [],
  loadProviders: [],
  behaviorRequests: [],
};
const save = () => void Storage.setItem(RECORD_KEY, JSON.stringify(record));

let profiles: GitIdentityProfile[] = [
  { id: "work", name: "Work identity", userName: "Work Person", userEmail: "work@example.com", color: "keyword", icon: "briefcase" },
];

const git: Pick<RuntimeAPIs["git"], "getGitIdentities" | "getGlobalGitIdentity" | "deleteGitIdentity" | "updateGitIdentity"> = {
  getGitIdentities: async () => {
    record.gitCalls.push("getGitIdentities");
    save();
    return profiles;
  },
  getGlobalGitIdentity: async () => {
    record.gitCalls.push("getGlobalGitIdentity");
    save();
    return { userName: "Global Person", userEmail: "global@example.com" };
  },
  updateGitIdentity: async (id: string, profile: GitIdentityProfile) => {
    record.gitCalls.push(`updateGitIdentity:${id}:${profile.name}`);
    profiles = profiles.map((entry) => entry.id === id ? profile : entry);
    save();
    return profile;
  },
  deleteGitIdentity: async (id: string) => {
    record.gitCalls.push(`deleteGitIdentity:${id}`);
    profiles = profiles.filter((profile) => profile.id !== id);
    save();
  },
};
// SAFETY: the pages under test reach only these git calls; every other runtime API stays unregistered, so a page that touches one fails the test.
registerRuntimeAPIs({ git } as RuntimeAPIs);

const MACHINE_SESSION_DIRECTORY = "/nodes/0123456789ab/work/app";

globalThis.fetch = async (input, init) => {
  const path = new URL(input instanceof Request ? input.url : String(input), "http://test.invalid").pathname;
  const headers = new Headers(init?.headers);
  record.behaviorRequests.push(`${init?.method ?? "GET"} ${path} ${headers.get("x-opencode-directory") ?? "hub"}`);
  save();
  const body = settingsResponseBody(path);
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
};

function settingsResponseBody(path: string) {
  switch (path) {
    case "/api/behavior/agents-md":
      return { content: "Be brief.\n", exists: true, path: "AGENTS.md" };
    case "/api/openchamber/tunnel/check":
      return { available: false, provider: "cloudflare", dependency: "cloudflared" };
    case "/api/openchamber/tunnel/status":
      return { active: false, url: null, mode: "quick", providerMetadata: null };
    default:
      return {};
  }
}

useProjectsStore.setState({ projects: [{ id: "app", path: DIRECTORY, label: "App" }], activeProjectId: "app" });
useUIStore.setState({ settingsProjectPath: null, settingsProvidersOpenRequested: "acme" });
useConfigStore.setState({
  loadProviders: async (options) => {
    record.loadProviders.push({ directory: options?.directory, source: options?.source });
    save();
  },
});

function SettingsPagesApp() {
  const page = signal<"git" | "providers" | "behavior" | "shortcuts" | "mcp" | "tunnel">("git");
  const identities = createGitIdentities();
  identities.load();
  const GitPage = SETTINGS_PAGES.git;
  const ProvidersPage = SETTINGS_PAGES.providers;
  const BehaviorPage = SETTINGS_PAGES.behavior;
  const ShortcutsPage = SETTINGS_PAGES.shortcuts;
  const McpPage = SETTINGS_PAGES.mcp;
  const TunnelPage = SETTINGS_PAGES.tunnel;
  return (
    <View class="flex-1">
      <View role="button" testID="show-tunnel" onPress={() => page.set("tunnel")}><Text>External tunnel</Text></View>
      <View role="button" testID="show-providers" onPress={() => page.set("providers")}><Text>Providers</Text></View>
      <View role="button" testID="show-shortcuts" onPress={() => page.set("shortcuts")}><Text>Shortcuts</Text></View>
      <View role="button" testID="show-machine-behavior" onPress={() => {
        useSessionUIStore.setState({ currentSessionDirectory: MACHINE_SESSION_DIRECTORY });
        page.set("behavior");
      }}><Text>Behavior on a machine</Text></View>
      <View role="button" testID="show-machine-mcp" onPress={() => {
        useSessionUIStore.setState({ currentSessionDirectory: MACHINE_SESSION_DIRECTORY });
        page.set("mcp");
      }}><Text>MCP on a machine</Text></View>
      <View role="button" testID="delete-work" onPress={() => {
        void identities.deleteProfile("work").then((ok) => {
          record.gitCalls.push(`deleted:${String(ok)}`);
          save();
        });
      }}><Text>Delete work identity</Text></View>
      <View role="button" testID="rename-work" onPress={() => {
        void identities.updateProfile("work", { ...profiles[0], name: "Renamed identity" }).then((ok) => {
          record.gitCalls.push(`updated:${String(ok)}`);
          save();
        });
      }}><Text>Rename work identity</Text></View>
      <Text testID="opened-request">{useUIStore((state) => state.settingsProvidersOpenRequested) ?? "none"}</Text>
      {page() === "git" && GitPage ? <GitPage testID="git-page" /> : null}
      {page() === "behavior" ? <BehaviorPage testID="behavior-page" /> : null}
      {page() === "providers" && ProvidersPage ? <ProvidersPage testID="providers-page" /> : null}
      {page() === "shortcuts" ? <ShortcutsPage testID="shortcuts-page" /> : null}
      {page() === "mcp" && McpPage ? <McpPage testID="mcp-page" /> : null}
      {page() === "tunnel" ? <TunnelPage testID="tunnel-page" /> : null}
    </View>
  );
}

mount(SettingsPagesApp);
