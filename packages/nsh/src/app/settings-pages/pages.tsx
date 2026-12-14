import { cleanup, computed, effect, signal, untracked } from "nsh";
import type { JSX } from "nsh";
import { z } from "zod";
import type { SettingsPageEntry, SettingsPageRegistry } from "../settings/registry";

import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { OpenChamberSection } from "@/components/sections/openchamber/types";
import { projectSettingsTabAnchors, useProjectSettingsTabStore } from "@/components/sections/projects/projectSettingsTabs";
import { useProjectSetup } from "@/components/sections/projects/useProjectSetup";
import { isVSCodeRuntime } from "@/lib/desktop";
import { fetchProjectEnvironment, reloadProjectEnvironment, updateProjectEnvironment } from "@/lib/environmentApi";
import { checkIsGitRepository } from "@/lib/gitApi";
import { remoteDirectoryHeaders } from "@/lib/locations/location";
import { saveWorktreeSetupWaitEnabled, updateProjectSetup, updateSharedProjectSetup } from "@/lib/openchamberConfig";
import { updateDesktopSettings } from "@/lib/persistence";
import { iconBackgroundForProjectColor, PROJECT_ICONS, resolveProjectColor } from "@/lib/projectGlyphs";
import { getResponseStylePresetInstructions, loadResponseStyleSettings } from "@/lib/responseStyle";
import { runtimeFetch } from "@/lib/runtime-fetch";
import { captureRuntimeInstance, getRuntimeKey, subscribeRuntimeEndpointChanged } from "@/lib/runtime-switch";
import { setFilesViewShowGitignored, useFilesViewShowGitignored } from "@/lib/filesViewShowGitignored";
import { useSettingsTarget } from "@/lib/settings/machine-target";
import { ensureSharedSetupTrusted, resetSharedSetupTrust } from "@/lib/sharedTrustConfirmation";
import { buildManagedAccountOptions, getManagedCredentialSourceLabelKey } from "@/lib/source-control/identity";
import { useSourceControlDescriptorOf, useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import type { SettingsPageSlug } from "@/lib/settings/metadata";
import { useEnterpriseMode } from "@/stores/useEnterprisePolicyStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { getSourceControlAuthKey, useConnectedAccountIds, useSourceControlAuthStore } from "@/stores/useSourceControlAuthStore";
import { useUIStore } from "@/stores/useUIStore";

import { t, translate } from "../../lib/i18n";
import { select } from "../../state/bind";
import { BehaviorPage } from "../../ui/behavior-page";
import type { BehaviorAgentsMdRequest, BehaviorApiResponse, BehaviorSettingsChanges, BehaviorSettingsData } from "../../ui/behavior-page";
import { GitPage } from "../../ui/git-page";
import { OpenChamberPage } from "../../ui/open-chamber-page";
import type { OpenChamberSettingsSurface } from "../../ui/open-chamber-page";
import { ProjectsPage } from "../../ui/projects-page";
import { SettingsPageLayout } from "../../ui/settings-page-layout";
import { AccountPageHost } from "./account-host";
import { ExtensionsPageHost } from "./extensions-host";
import { createGitIdentities } from "./git-identities";
import { MagicPromptsPageHost, MagicPromptsSidebarHost } from "./magic-prompts-host";
import { McpPageHost } from "./mcp-host";
import { PluginsPageHost } from "./plugins-host";
import { RoutingPageHost } from "./routing-host";
import { isLocalDesktop } from "./desktop-bridge";
import { desktopWindowsAvailable } from "../../host/desktop-windows";
import { openChamberChildSettings } from "./openchamber";
import { SkillsCatalogPageHost, SkillsInstalledPageHost, SkillsSidebarHost } from "./skills-host";
import { SnippetsPageHost, SnippetsSidebarHost } from "./snippets-host";
import { UsagePageHost, UsageSidebarHost } from "./usage-host";
import { WebSearchPageHost } from "./web-search-host";
import { useHook } from "../../state/hooks/use-hook";
import type { ProjectSetupWrites } from "../../ui/project-general-tab";
import { AboutPageHost } from "./about-host";
import type { AboutServerInfo } from "./about-host";
import { ProvidersPageHost } from "./providers-host";
import { RemoteInstancesPageHost } from "./remote-instances-host";
import { AgentsPageHost, AgentsSidebarHost, CommandsPageHost, CommandsSidebarHost, ProjectsSidebarHost } from "./opencode-pages";
import { refreshIntegrationRegistries } from "./integration-registries";
import { IntegrationsPageHost } from "./integrations-host";

export type SettingsPageComponentProps = { testID?: string };
export type SettingsPageComponent = (props: SettingsPageComponentProps) => JSX.Element;

const mobile = () => select(useUIStore, (state) => state.isMobile);

function runtimeKey() {
  const key = signal(getRuntimeKey());
  const epoch = signal(0);
  const unsubscribe = subscribeRuntimeEndpointChanged(() => {
    key.set(getRuntimeKey());
    epoch.update((value) => value + 1);
  });
  cleanup(unsubscribe);
  return { key, epoch };
}

function settingsSurface(runtimeKeyValue: string): OpenChamberSettingsSurface {
  // SAFETY: the window seam installs window.Capacitor on phones only; a desktop window has no such property.
  const host = (globalThis as { window?: { Capacitor?: { isNativePlatform?: () => boolean } } }).window;
  if (host?.Capacitor?.isNativePlatform?.() === true) return "native-mobile";
  if (!desktopWindowsAvailable) return "web";
  return runtimeKeyValue === "local" && isLocalDesktop() ? "desktop-local" : "desktop-remote";
}

function OpenChamberSectionPage(section: OpenChamberSection): SettingsPageComponent {
  return (props) => {
    const runtime = runtimeKey();
    const childSettings = openChamberChildSettings(section);
    return (
      <OpenChamberPage
        testID={props.testID}
        section={section}
        surface={settingsSurface(runtime.key())}
        runtimeEndpointEpoch={runtime.epoch()}
        childSettings={childSettings()}
      />
    );
  };
}

function RemoteInstancesPage(props: SettingsPageComponentProps) {
  const runtime = runtimeKey();
  return <RemoteInstancesPageHost testID={props.testID} runtimeKey={runtime.key} />;
}

function ProvidersPage(props: SettingsPageComponentProps) {
  const runtime = runtimeKey();
  const isMobile = mobile();
  return <ProvidersPageHost testID={props.testID} runtime={runtime} isMobile={isMobile()} />;
}

function GitPageHost(props: SettingsPageComponentProps) {
  const identities = createGitIdentities();
  const isMobile = mobile();
  const runtime = runtimeKey();
  let first = true;
  effect(() => {
    runtime.key();
    if (first) {
      first = false;
      return;
    }
    untracked(identities.load);
  });
  refreshIntegrationRegistries(runtime.epoch);
  const showGitignored = useHook(() => useFilesViewShowGitignored());
  const connectedAccountIds = useHook(() => useConnectedAccountIds());
  const descriptorOf = useHook(() => useSourceControlDescriptorOf());
  const providers = select(useSourceControlProviderRegistry, (state) => state.ordered);
  const byId = select(useSourceControlProviderRegistry, (state) => state.byId);
  const authIdentities = select(useSourceControlAuthStore, (state) => state.identities);
  const authEntries = select(useSourceControlAuthStore, (state) => state.entries);
  const sourceControl = () => getRegisteredRuntimeAPIs()?.sourceControl;
  const accountOptions = computed(() => authIdentities().flatMap((identity) => {
    const entry = authEntries()[getSourceControlAuthKey(identity)];
    if (!entry?.hasChecked || entry.status?.status !== "connected") return [];
    return buildManagedAccountOptions(identity, descriptorOf()(identity.provider), entry.status.accounts, (account) => translate(getManagedCredentialSourceLabelKey(account.source)));
  }));
  return (
    <GitPage
      testID={props.testID}
      isMobile={isMobile()}
      showGitignored={showGitignored()}
      setFilesViewShowGitignored={(checked) => setFilesViewShowGitignored(checked)}
      identities={identities.data()}
      loadIdentities={identities.load}
      refreshIdentityAccounts={(accounts) => {
        const api = sourceControl();
        if (api) void useSourceControlAuthStore.getState().refreshIdentityAccounts(api, [...accounts]);
      }}
      connectedAccountIds={connectedAccountIds()}
      listedAccounts={(account) => authEntries()[getSourceControlAuthKey(account)]?.status?.accounts ?? null}
      descriptorOf={descriptorOf()}
      providerDescriptor={(id) => byId().get(id)}
      deleteProfile={identities.deleteProfile}
      setDefaultGitIdentityId={identities.setDefaultGitIdentityId}
      editor={{
        getProfileById: identities.getProfileById,
        createProfile: identities.createProfile,
        updateProfile: identities.updateProfile,
        accountOptions: accountOptions(),
        refreshAccounts: () => {
          const api = sourceControl();
          if (api) void useSourceControlAuthStore.getState().refreshAll(api);
        },
        providers: providers(),
      }}
    />
  );
}

const PROJECT_ENVIRONMENT_API = { fetchProjectEnvironment, reloadProjectEnvironment, updateProjectEnvironment };
const PROJECT_SETUP_WRITES: ProjectSetupWrites = {
  updateProjectSetup,
  updateSharedProjectSetup: async (project, patch) => Boolean(await updateSharedProjectSetup(project, patch)),
  ensureSharedSetupTrusted: async (project, setup) => { await ensureSharedSetupTrusted(project, setup); },
  resetSharedSetupTrust,
};
const PROJECT_IDENTITY_ICONS = { projectIcons: PROJECT_ICONS, resolveProjectColor, iconBackgroundForProjectColor };

function ProjectsPageHost(props: SettingsPageComponentProps) {
  const isMobile = mobile();
  const tab = select(useProjectSettingsTabStore, (state) => state.tab);
  const projects = select(useProjectsStore, (state) => state.projects);
  const selectedId = select(useUIStore, (state) => state.settingsProjectsSelectedId);
  const refKey = computed(() => {
    const project = projects().find(({ id }) => id === selectedId()) ?? projects()[0];
    return project ? JSON.stringify([project.id, project.path]) : null;
  });
  const projectRef = computed(() => {
    const key = refKey();
    if (!key) return { id: "", path: "" };
    const [id, path] = z.tuple([z.string(), z.string()]).parse(JSON.parse(key));
    return { id, path };
  });
  const setup = useHook(() => useProjectSetup(projectRef()));
  const enterpriseMode = useHook(() => useEnterpriseMode());
  return (
    <ProjectsPage
      testID={props.testID}
      isMobile={isMobile()}
      tab={tab()}
      onTabChange={(next) => useProjectSettingsTabStore.getState().setTab(next)}
      setupState={() => setup()}
      panel={{
        settingsTabAnchors: projectSettingsTabAnchors,
        identityIcons: PROJECT_IDENTITY_ICONS,
        setupWrites: PROJECT_SETUP_WRITES,
        checkIsGitRepository,
        saveWorktreeSetupWaitEnabled,
        environmentApi: PROJECT_ENVIRONMENT_API,
        enterpriseMode: enterpriseMode(),
        vscodeRuntime: isVSCodeRuntime(),
      }}
    />
  );
}

function IntegrationsPage(props: SettingsPageComponentProps) {
  const isMobile = mobile();
  const runtime = runtimeKey();
  return <IntegrationsPageHost testID={props.testID} isMobile={isMobile()} runtimeEpoch={runtime.epoch} />;
}

const AGENTS_MD_ROUTE = "/api/behavior/agents-md";

function behaviorRequests(directory: string | null) {
  const remoteHeaders = remoteDirectoryHeaders(directory);
  return {
    requestAgentsMd: (request: BehaviorAgentsMdRequest): Promise<BehaviorApiResponse> => request.method === "GET"
      ? runtimeFetch(AGENTS_MD_ROUTE, { method: "GET", headers: { ...remoteHeaders, Accept: "application/json" }, signal: request.signal })
      : runtimeFetch(AGENTS_MD_ROUTE, {
        method: "PUT",
        headers: { ...remoteHeaders, "Content-Type": "application/json", Accept: "application/json" },
        body: request.body,
        signal: request.signal,
      }),
    loadResponseStyleSettings: (signal: AbortSignal): Promise<BehaviorSettingsData | null> => loadResponseStyleSettings(directory, signal),
    writeBehaviorSettings: (changes: BehaviorSettingsChanges): Promise<{ ok: boolean }> => remoteHeaders
      ? runtimeFetch("/api/behavior/settings", { method: "PUT", headers: { ...remoteHeaders, "Content-Type": "application/json" }, body: JSON.stringify(changes) })
      : updateDesktopSettings(changes),
  };
}

function BehaviorPageHost(props: SettingsPageComponentProps) {
  const target = useHook(() => useSettingsTarget("opencode", "machine"));
  const directory = computed(() => isVSCodeRuntime() ? null : target().routeDirectory);
  return () => {
    const current = directory();
    const requests = behaviorRequests(current);
    return (
      <BehaviorPage
        testID={props.testID}
        directory={current}
        requestAgentsMd={requests.requestAgentsMd}
        loadResponseStyleSettings={requests.loadResponseStyleSettings}
        writeBehaviorSettings={requests.writeBehaviorSettings}
        presetInstructions={getResponseStylePresetInstructions}
      />
    );
  };
}

const systemInfoSchema = z.object({
  openchamberVersion: z.string().optional(),
  runtime: z.string().optional(),
  port: z.number().finite().positive().nullish().catch(null),
  tunnelUrl: z.string().nullish().catch(null),
});

function serverInfo() {
  const empty = { version: null, web: false, serviceUrls: null };
  const info = signal<AboutServerInfo>(empty);
  const revision = signal(0);
  const runtime = runtimeKey();
  effect(() => {
    runtime.key();
    revision();
    const current = captureRuntimeInstance();
    const abort = new AbortController();
    info.set(empty);
    void untracked(async () => {
      try {
        const response = await runtimeFetch("/api/system/info", { method: "GET", headers: { Accept: "application/json" }, signal: abort.signal });
        if (!response.ok) return;
        const data = systemInfoSchema.safeParse(await response.json().catch(() => null));
        if (!data.success || abort.signal.aborted || !current()) return;
        info.set({
          version: data.data.openchamberVersion?.trim() || null,
          web: data.data.runtime === "web",
          serviceUrls: { port: data.data.port ?? null, tunnelUrl: data.data.tunnelUrl?.trim() || null },
        });
      } catch {
        if (!abort.signal.aborted && current()) info.set(empty);
      }
    });
    return () => abort.abort();
  });
  return { info, reload: () => revision.update((value) => value + 1) };
}

function AboutPage(props: SettingsPageComponentProps) {
  const isMobile = mobile();
  const server = serverInfo();
  return (
    <SettingsPageLayout title={t("settings.page.about.title")} showSaveStatus={false} namedBySidebar>
      <AboutPageHost testID={props.testID} isMobile={isMobile()} server={server.info} onServerUpdated={server.reload} />
    </SettingsPageLayout>
  );
}

export const SETTINGS_PAGES = {
  general: OpenChamberSectionPage("general"),
  appearance: OpenChamberSectionPage("visual"),
  chat: OpenChamberSectionPage("chat"),
  notifications: OpenChamberSectionPage("notifications"),
  sessions: OpenChamberSectionPage("sessions"),
  shortcuts: OpenChamberSectionPage("shortcuts"),
  voice: OpenChamberSectionPage("voice"),
  tunnel: OpenChamberSectionPage("tunnel"),
  "isolated-spaces": OpenChamberSectionPage("spaces"),
  providers: ProvidersPage,
  agents: AgentsPageHost,
  git: GitPageHost,
  projects: ProjectsPageHost,
  integrations: IntegrationsPage,
  about: AboutPage,
  "remote-instances": RemoteInstancesPage,
  behavior: BehaviorPageHost,
  commands: CommandsPageHost,
  mcp: McpPageHost,
  plugins: PluginsPageHost,
  "skills.installed": SkillsInstalledPageHost,
  "skills.catalog": SkillsCatalogPageHost,
  "web-search": WebSearchPageHost,
  usage: UsagePageHost,
  "magic-prompts": MagicPromptsPageHost,
  snippets: SnippetsPageHost,
  account: AccountPageHost,
  routing: RoutingPageHost,
  extensions: ExtensionsPageHost,
  home: undefined,
} satisfies Record<SettingsPageSlug, SettingsPageComponent | undefined>;

export type SettingsSidebarComponent = (props: { onItemSelect?: () => void }) => JSX.Element;

export const SETTINGS_SIDEBARS = {
  agents: AgentsSidebarHost,
  commands: CommandsSidebarHost,
  projects: ProjectsSidebarHost,
  "skills.installed": SkillsSidebarHost,
  usage: UsageSidebarHost,
  "magic-prompts": MagicPromptsSidebarHost,
  snippets: SnippetsSidebarHost,
} satisfies Partial<Record<SettingsPageSlug, SettingsSidebarComponent>>;

export const SETTINGS_PAGE_REGISTRY: SettingsPageRegistry = Object.fromEntries<SettingsPageEntry>(
  Object.entries(SETTINGS_PAGES).flatMap(([slug, page]) => {
    const sidebar = (SETTINGS_SIDEBARS as Partial<Record<string, SettingsSidebarComponent>>)[slug];
    return page ? [[slug, { page: () => page({}), sidebar }]] : [];
  }),
);

export function renderSettingsPage(slug: SettingsPageSlug, testID?: string): JSX.Element | undefined {
  const Page = SETTINGS_PAGES[slug];
  return Page ? <Page testID={testID} /> : undefined;
}

export function SettingsPage(props: { slug: SettingsPageSlug; testID?: string }) {
  return () => renderSettingsPage(props.slug, props.testID) ?? null;
}
