import { computed, effect, platform, signal, untracked } from "nsh";
import type { Accessor, JSX } from "nsh";
import { useShallow } from "zustand/shallow";

import { chatSettingsTabForSearchTarget, useChatSettingsTabStore } from "@/components/sections/openchamber/chatSettingsTabs";
import { voiceTabForTarget, useVoiceTab } from "@/components/sections/openchamber/voiceSettingsTabs";
import { themeVariantForSearchTarget, useThemeVariantTabStore } from "@/components/sections/openchamber/themeVariantTab";
import { projectSettingsTabForSearchTarget, useProjectSettingsTabStore } from "@/components/sections/projects/projectSettingsTabs";
import { useMachineSettingsSupport } from "@/hooks/useMachineSettingsSupport";
import { useHasPairedMachines, useLoadMachineMarks, useMachines } from "@/hooks/useMachines";
import { outboundProxySupported } from "../../state/settings-bridge";
import { useSettingsDirectory } from "@/hooks/useSettingsDirectory";
import { useSettingsRuntimeContext } from "@/hooks/useSettingsRuntimeContext";
import { retryMachine } from "@/lib/locations/nodes-api";
import { useNodesStore } from "@/lib/locations/nodes-store";
import { getRuntimeKey } from "@/lib/runtime-switch";
import {
  captureSettingsTarget,
  selectSettingsTarget,
  settingsTarget,
  settingsTargetArea,
  useSettingsTarget,
  type SettingsTargetArea,
} from "@/lib/settings/machine-target";
import { getSettingsNavIcon, getSettingsPageMeta, SETTINGS_PAGE_METADATA, type SettingsPageSlug } from "@/lib/settings/metadata";
import { acknowledgeNewSettingPage, getNewSettingPages, isNewSetting } from "@/lib/settings/newSettings";
import { settingsPageTitleKey } from "@/lib/settings/pageTitle";
import {
  buildSettingsSearchResults,
  isSettingsAnchorAvailable,
  type SettingsSearchAvailabilityContext,
  type SettingsSearchResult,
} from "@/lib/settings/search";
import { useSourceControlProviders } from "@/lib/source-control/providers/registry";
import { useTrackerDescriptors } from "@/lib/trackers/registry";
import { useAgentsStore } from "@/stores/useAgentsStore";
import { useCommandsStore } from "@/stores/useCommandsStore";
import { useConfigStore } from "@/stores/useConfigStore";
import { refreshRecentGlobalSessions } from "@/stores/useGlobalSessionsStore";
import { useMcpConfigStore } from "@/stores/useMcpConfigStore";
import { accountsAvailableIn, useOpenChamberAccountStore } from "@/stores/useOpenChamberAccountStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSkillsStore } from "@/stores/useSkillsStore";
import { getSettingsSnippetsStore } from "@/stores/useSnippetsStore";
import { useUIStore } from "@/stores/useUIStore";

import { desktopWindowsAvailable } from "../../host/desktop-windows";
import { titleBarChrome } from "../../host/title-bar";
import { emitToPackagesUi } from "../../host/window";
import { browserPreviewAvailable } from "../../lib/browser/preview-availability";
import { t } from "../../lib/i18n";
import { memo, select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { useConfirmRequest } from "../../ui/confirm-dialog";
import { icons } from "../../ui/icons";
import { finishLaterParts } from "../../ui/later-part";
import { revealSettingsAnchor } from "../../ui/settings-anchors";
import { SettingsMachineTarget } from "../../ui/settings-machine-target";
import { SettingsAvailabilityProvider } from "../../ui/settings-section";
import type { SettingsViewProps } from "../../ui/settings-view";
import { mcpSkillsSupport } from "./mcp-skills-support";
import { translateUi } from "../../lib/i18n/ui-translate";

type ViewProps = Required<Pick<SettingsViewProps, "getSearchResults" | "prepareSearchTarget" | "revealSearchItem" | "acknowledgeNewSettingPage">>;
type NavArea = "opencode" | "library";

const REVEAL_ATTEMPTS = 30;
const REVEAL_FRAME_MS = 16;

const isIconName = (name: string): name is keyof typeof icons => name in icons;

const touchDevice = () => platform.idiom === "phone" || platform.idiom === "pad";

// A search hit must land on a row that exists and does something. The kept-tabs
// limit has no reader in NSH — no pane keeps a browser tab mounted behind the
// shown one — so that row is gone here whatever the browser release gate says;
// the browser-panel rows follow the same capability the page does.
const supportsSettingsItem = (id: string) => {
  if (id === "appearance.live-browser-tabs" || id === "appearance.mobile-keyboard-mode") return false;
  if (id.startsWith("sessions.desktop-window-controls-")) return titleBarChrome() === "frameless";
  if (id === "appearance.open-links-in-browser-panel") return desktopWindowsAvailable && browserPreviewAvailable;
  return id !== "sessions.agent-browser-logins" || desktopWindowsAvailable;
};

const nextUniqueName = (base: string, existing: Iterable<string>) => {
  const taken = new Set(existing);
  let name = base;
  for (let counter = 1; taken.has(name); counter += 1) name = `${base}-${counter}`;
  return name;
};

export const openSettingsTabFor = (itemId: string) => {
  const chatTab = chatSettingsTabForSearchTarget(itemId);
  if (chatTab) useChatSettingsTabStore.getState().setTab(chatTab);
  const voiceTab = voiceTabForTarget(itemId);
  if (voiceTab) useVoiceTab.getState().setTab(voiceTab);
  const variant = themeVariantForSearchTarget(itemId);
  if (variant) useThemeVariantTabStore.getState().setVariant(variant);
};

const prepareDraft = (result: Pick<SettingsSearchResult, "id">): string => {
  if (result.id.startsWith("agents.")) {
    const store = useAgentsStore.getState();
    const name = nextUniqueName("new-agent", store.agents.map((agent) => agent.name));
    store.setAgentDraft({ name, scope: "user" });
    store.setSelectedAgent(name);
    return result.id === "agents.create" ? "agents.name" : result.id;
  }
  if (result.id.startsWith("commands.")) {
    const store = useCommandsStore.getState();
    const name = nextUniqueName("new-command", store.commands.map((command) => command.name));
    store.setCommandDraft({ name, scope: "user" });
    store.setSelectedCommand(name);
    return result.id === "commands.create" ? "commands.name" : result.id;
  }
  if (result.id.startsWith("mcp.")) {
    const store = useMcpConfigStore.getState();
    const name = nextUniqueName("new-mcp-server", store.mcpServers.map((server) => server.name));
    store.setMcpDraft({
      name, scope: "user", type: "local", command: [], url: "", environment: [], headers: [], oauthEnabled: true,
      oauthClientId: "", oauthClientSecret: "", oauthScope: "", oauthRedirectUri: "", oauthCallbackPort: "",
      oauthAuthServerMetadataUrl: "", protocol: "auto", timeoutStartup: "", timeoutCatalog: "", timeoutExecution: "",
      codemode: "default", disabled: false,
    });
    store.setSelectedMcp(name);
    return result.id === "mcp.create" ? "mcp.server" : result.id;
  }
  if (result.id.startsWith("snippets.")) {
    const store = getSettingsSnippetsStore().getState();
    const name = nextUniqueName("new-snippet", store.snippets.map((snippet) => snippet.name));
    store.setSnippetDraft({ name, scope: "global" });
    store.setSelectedSnippet(name);
    return result.id === "snippets.create" ? "snippets.content" : result.id;
  }
  if (result.id.startsWith("skills.")) {
    const store = useSkillsStore.getState();
    const name = nextUniqueName("new-skill", store.skills.map((skill) => skill.name));
    store.setSkillDraft({ name, scope: "user", source: "opencode", description: "", instructions: "" });
    store.setSelectedSkill(name);
    return result.id === "skills.create" ? "skills.basic-information" : result.id;
  }
  if (result.id === "providers.connect") useUIStore.getState().setSettingsProvidersConnectRequested(true);
  if (result.id === "providers.classification" || result.id === "providers.classification.format") {
    useUIStore.getState().setSettingsProvidersClassificationRequested(true);
  }
  if (result.id === "plugins.create") return "plugins.spec";
  if (result.id === "extensions.gitIdentity") return "extensions.add";
  const projectTab = projectSettingsTabForSearchTarget(result.id);
  if (projectTab) useProjectSettingsTabStore.getState().setTab(projectTab);
  openSettingsTabFor(result.id);
  return result.id;
};

export type SettingsShellContext = ViewProps & {
  pages: Accessor<NonNullable<SettingsViewProps["pages"]>>;
  confirmSnippetReplacement: () => Promise<boolean>;
  searchContext: Accessor<SettingsSearchAvailabilityContext>;
  newSettingPages: Accessor<SettingsPageSlug[]>;
  accountPageClosed: Accessor<boolean>;
  isMobile: Accessor<boolean>;
  openPluginAdd: () => void;
  renderConfirmDialog: () => JSX.Element;
  withAvailability: (render: (() => JSX.Element) | undefined) => JSX.Element | undefined;
};

export function settingsShellContext(open: Accessor<boolean>): SettingsShellContext {
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const isDesktop = !touchDevice() && platform.os !== "web";
  const runtime = useHook(() => useSettingsRuntimeContext(isDesktop, isMobile()));
  const voiceSettings = useHook(() => useConfigStore(useShallow((state) => ({
    showMessageTTSButtons: state.showMessageTTSButtons,
    autoReadAloudEnabled: state.autoReadAloudEnabled,
    voiceProvider: state.voiceProvider,
    dictationEnabled: state.dictationEnabled,
    sttProvider: state.sttProvider,
  }))));
  const overviewFeatureAvailable = select(useUIStore, (state) => state.overviewFeatureAvailable);
  const trackers = useHook(() => useTrackerDescriptors());
  const sourceControlProviders = useHook(() => useSourceControlProviders());
  const accountPageClosed = select(useOpenChamberAccountStore, (state) => state.status !== null && !accountsAvailableIn(state.status));
  const mcpSkillsFlagSupported = mcpSkillsSupport(open);
  const newRevision = signal(0);
  const availabilityRevision = signal(0);
  const isolatedSpacesEnabled = select(useUIStore, (state) => state.isolatedSpacesEnabled);
  const recheckAvailability = () => availabilityRevision.update((value) => value + 1);
  effect(() => { if (open()) untracked(recheckAvailability); });
  effect(() => { if (isolatedSpacesEnabled()) untracked(recheckAvailability); });

  const searchContext = computed((): SettingsSearchAvailabilityContext => ({
    ...runtime(),
    isDesktopLocalOrigin: isDesktop && getRuntimeKey() === "local",
    isMac: isDesktop && platform.os === "macos",
    isWindows: isDesktop && platform.os === "windows",
    isLinux: isDesktop && platform.os === "linux",
    voiceSettings: voiceSettings(),
    overviewFeatureAvailable: overviewFeatureAvailable(),
    outboundProxySupported: outboundProxySupported(),
    mcpSkillsFlagSupported: mcpSkillsFlagSupported(),
  }));

  const pages = computed(() => {
    availabilityRevision();
    return SETTINGS_PAGE_METADATA
      .filter((page) => page.slug !== "home")
      .map((page) => {
        const icon = getSettingsNavIcon(page.slug);
        return {
          slug: page.slug,
          group: page.group,
          kind: page.kind,
          icon: icon && isIconName(icon) ? icon : undefined,
          available: page.isAvailable?.(searchContext()) ?? true,
        };
      });
  });

  const newSettingPages = computed(() => {
    newRevision();
    availabilityRevision();
    return getNewSettingPages(searchContext());
  });

  const getPageTitle = (slug: SettingsPageSlug) => translateUi(settingsPageTitleKey(slug));
  const getSearchResults = (query: string) => buildSettingsSearchResults({
    query,
    runtimeCtx: searchContext(),
    t: translateUi,
    getPageTitle,
    trackers: trackers(),
    sourceControlProviders: sourceControlProviders(),
  }).filter((item) => supportsSettingsItem(item.id));

  const confirm = useConfirmRequest({ get cancel() { return t("dialog.common.actions.cancel"); } }, "settings-snippet-replace");
  const confirmSnippetReplacement = async () => {
    const store = getSettingsSnippetsStore();
    const { editorDraft, selectedSnippetName } = store.getState();
    if (!editorDraft) return true;
    const discard = await confirm.confirm({
      title: t("settings.snippets.sidebar.dialog.discardTitle"),
      message: t("settings.snippets.sidebar.dialog.discardDescription", { name: selectedSnippetName ?? "" }),
      action: t("settings.snippets.sidebar.dialog.discard"),
    });
    if (!discard || getSettingsSnippetsStore() !== store || store.getState().editorDraft !== editorDraft) return false;
    store.getState().setEditorDraft(null);
    return true;
  };

  const prepareSearchTarget = async (result: Pick<SettingsSearchResult, "id">) => {
    if (result.id.startsWith("snippets.") && !await confirmSnippetReplacement()) return null;
    return prepareDraft(result);
  };

  let revealRun = 0;
  const revealSearchItem = (id: string) => {
    const run = ++revealRun;
    let attempts = 0;
    const attempt = () => {
      finishLaterParts();
      if (run !== revealRun || revealSettingsAnchor(id)) return;
      attempts += 1;
      if (attempts < REVEAL_ATTEMPTS) setTimeout(attempt, REVEAL_FRAME_MS);
    };
    setTimeout(attempt, 0);
  };

  const withAvailability = (render: (() => JSX.Element) | undefined) => render === undefined ? undefined : (
    <SettingsAvailabilityProvider
      value={untracked(searchContext)}
      isSettingsAnchorAvailable={(anchorId) => supportsSettingsItem(anchorId) && isSettingsAnchorAvailable(anchorId, searchContext())}
      isNewSetting={isNewSetting}
    >
      {() => untracked(render)}
    </SettingsAvailabilityProvider>
  );

  return {
    pages,
    confirmSnippetReplacement,
    searchContext,
    newSettingPages,
    accountPageClosed,
    isMobile,
    getSearchResults,
    prepareSearchTarget,
    revealSearchItem,
    acknowledgeNewSettingPage: (slug) => {
      acknowledgeNewSettingPage(slug, untracked(searchContext));
      newRevision.update((value) => value + 1);
    },
    openPluginAdd: () => setTimeout(() => emitToPackagesUi("openchamber:settings-open-plugin-add"), 50),
    renderConfirmDialog: confirm.renderDialog,
    withAvailability,
  };
}

type SettingsTargets = {
  navGroupTarget: NonNullable<SettingsViewProps["navGroupTarget"]>;
  selectTarget: NonNullable<SettingsViewProps["selectTarget"]>;
  pageTarget: Accessor<SettingsViewProps["target"]>;
  renderMachineTarget: NonNullable<SettingsViewProps["renderMachineTarget"]>;
};

function MachineTargetHost(props: { area: NavArea; scope: "checkout" | "machine"; children: JSX.Element; select: SettingsTargetSelectHandler }) {
  const target = useHook(() => useSettingsTarget(props.area, props.scope));
  const node = select(useNodesStore, (state) => {
    const machine = target().machine;
    return machine ? state.nodes.get(machine) : undefined;
  });
  const support = useHook(() => useMachineSettingsSupport(target().machine, target().available));
  return (
    <SettingsMachineTarget
      area={props.area}
      scope={props.scope}
      target={target()}
      node={node()}
      support={support().support}
      runtimeKey={getRuntimeKey()}
      retryMachine={(machine) => retryMachine(machine).then(() => undefined)}
      refreshRecentGlobalSessions={() => { void refreshRecentGlobalSessions(); }}
      retrySupport={() => support().retry()}
      onSelectTarget={props.select}
    >
      {props.children}
    </SettingsMachineTarget>
  );
}

type SettingsTargetSelectHandler = (area: SettingsTargetArea, machine: string | null, directory: string | null) => Promise<void>;

export function settingsTargets(page: Accessor<SettingsPageSlug>, confirmSnippetDialog: () => Promise<boolean>): SettingsTargets {
  useHook(() => useLoadMachineMarks(true));
  const hasMachines = useHook(() => useHasPairedMachines());
  const nodes = useHook(() => useMachines());
  const opencode = useHook(() => useSettingsTarget("opencode"));
  const library = useHook(() => useSettingsTarget("library"));
  const nodeMarks = select(useNodesStore, (state) => state.nodes);

  const selectTarget: SettingsTargetSelectHandler = async (area, machine, directory) => {
    const current = settingsTarget(area);
    if (current.machine === machine && current.directory === directory) return;
    const active = captureSettingsTarget(area);
    if (area === "library" && (!await confirmSnippetDialog() || !active())) return;
    selectSettingsTarget(area, machine, directory);
  };

  const areaOf = (slug: SettingsPageSlug): NavArea | null => {
    const area = settingsTargetArea(getSettingsPageMeta(slug)?.group);
    return area === "opencode" || area === "library" ? area : null;
  };
  const targetOf = (area: NavArea) => (area === "opencode" ? opencode() : library());

  return {
    navGroupTarget: (group) => {
      const area = settingsTargetArea(group);
      if (area !== "opencode" && area !== "library") return { area: null };
      const target = targetOf(area);
      return { area, machine: target.machine, pending: target.pending, hasMachines: hasMachines(), nodes: nodes() };
    },
    selectTarget,
    pageTarget: () => {
      const area = areaOf(page());
      if (!area) return null;
      const machine = targetOf(area).machine;
      return { area, machine, node: machine ? nodeMarks().get(machine) ?? null : null };
    },
    renderMachineTarget: (area, scope, content) => (
      <MachineTargetHost area={area} scope={scope} select={selectTarget}>{content}</MachineTargetHost>
    ),
  };
}

export function loadPageStores(page: Accessor<SettingsPageSlug>, open: Accessor<boolean>): Accessor<string> {
  const legacyDirectory = useHook(() => useSettingsDirectory());
  const opencode = useHook(() => useSettingsTarget("opencode"));
  const library = useHook(() => useSettingsTarget("library"));
  const behavior = useHook(() => useSettingsTarget("opencode", "machine"));
  const usage = useHook(() => useSettingsTarget("usage", "machine"));
  const activeProjectId = select(useProjectsStore, (state) => state.activeProjectId);
  const catalogReloadRevision = select(useConfigStore, (state) => state.catalogReloadRevision);
  effect(() => {
    const slug = page();
    activeProjectId();
    catalogReloadRevision();
    if (!open()) return;
    const area = settingsTargetArea(getSettingsPageMeta(slug)?.group);
    const target = area === "library" ? library() : slug === "behavior" ? behavior() : area === "opencode" ? opencode() : null;
    if (target && !target.available) return;
    const directory = target ? target.routeDirectory : legacyDirectory();
    untracked(() => {
      if (slug === "agents") void useAgentsStore.getState().loadAgents(directory);
      else if (slug === "commands") void useCommandsStore.getState().loadCommands(directory);
      else if (slug === "mcp") void useMcpConfigStore.getState().loadMcpConfigs({ directory });
      else if (slug === "skills.installed" || slug === "skills.catalog") void useSkillsStore.getState().loadSkills(directory);
    });
  });
  const answersFor = memo(() => JSON.stringify([
    getRuntimeKey(), activeProjectId(), legacyDirectory(), catalogReloadRevision(),
    ...[opencode(), library(), behavior(), usage()].flatMap(({ machine, available, routeDirectory }) => [machine, available, routeDirectory]),
  ]));
  const changes = signal(0);
  effect(() => {
    answersFor();
    untracked(() => changes.update((count) => count + 1));
  });
  return () => String(changes());
}
