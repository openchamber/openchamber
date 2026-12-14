import { cleanup, computed, effect, signal, untracked } from "nsh";

import { applyImportedMcpToDraft, parseImportedMcpSnippet } from "@/components/sections/mcp/mcpImport";
import { MCP_DRAFT_OAUTH_UNSET, readCarriedOAuth } from "@/components/sections/mcp/mcpDraft";
import { getMcpOAuthMethods } from "@/components/sections/mcp/mcpOAuthIntegration";
import { useMcpOAuthIntegration } from "@/components/sections/mcp/useMcpOAuthIntegration";
import { useIntegrationPolicyState } from "@/components/sections/shared/useIntegrationPolicyBlock";
import { useMcpSavedOAuthReconnect } from "@/hooks/useMcpSavedOAuthReconnect";
import { locationOf } from "@/lib/locations/location";
import type { McpServerStatus } from "@/lib/opencode/model";
import { getRuntimeKey } from "@/lib/runtime-switch";
import {
  codemodeChoiceOf,
  envRecordToArray,
  hasLoadedMcpConfigsForDirectory,
  poolChoiceOf,
  selectMcpServersForDirectory,
  useMcpConfigStore,
} from "@/stores/useMcpConfigStore";
import type { McpDraft } from "@/stores/useMcpConfigStore";
import { useMcpStore } from "@/stores/useMcpStore";
import { MCP_APPS_SETTING, useExperimentalFlagSetting } from "@/hooks/useExperimentalFlagSetting";
import { SettingsDirectoryContext } from "@/hooks/useSettingsDirectory";

import { t } from "../../lib/i18n";
import { select } from "../../state/bind";
import { provide, useHook } from "../../state/hooks/use-hook";
import { McpGrid } from "../../ui/mcp-grid";
import { McpPage } from "../../ui/mcp-page";
import type { McpPageProps, McpPageServer } from "../../ui/mcp-page";
import { toast } from "../../ui/toast";
import { hasSettingsCheckout } from "./settings-directory";
import { settingsTargetHost } from "./settings-target";

type McpServer = NonNullable<ReturnType<ReturnType<typeof useMcpConfigStore.getState>["getMcpByName"]>>;
type ImportResult = ReturnType<NonNullable<McpPageProps["importDraft"]>>;

const msField = (value: number | undefined): string => (value === undefined ? "" : String(value));

const readMcpStatusError = (server: McpServerStatus | undefined): string | undefined =>
  server?.status.status === "failed" || server?.status.status === "needs_auth" ? server.status.error : undefined;

const buildMcpRuntimeActionKey = (name: string | null, directory: string | null): string =>
  `${name ?? "__none__"}::${directory?.trim() || "__global__"}`;

function draftOf(server: McpServer): McpDraft {
  const remote = server.type === "remote" ? server : null;
  return {
    ...readCarriedOAuth(remote?.oauth),
    name: server.name,
    scope: server.scope === "project" ? "project" : "user",
    type: server.type,
    command: server.type === "local" ? server.command ?? [] : [],
    cwd: server.type === "local" ? server.cwd ?? "" : "",
    url: remote?.url ?? "",
    environment: envRecordToArray(server.environment),
    headers: envRecordToArray(remote?.headers),
    oauthAuthServerMetadataUrl: remote && remote.oauth ? remote.oauth.auth_server_metadata_url ?? "" : "",
    protocol: server.protocol ?? "auto",
    timeoutStartup: msField(server.timeout?.startup),
    timeoutCatalog: msField(server.timeout?.catalog),
    timeoutExecution: msField(server.timeout?.execution),
    codemode: codemodeChoiceOf(server.codemode),
    pool: poolChoiceOf(server.pool),
    disabled: server.disabled === true,
  };
}

function importDraft(source: string, current: McpDraft, isNew: boolean): ImportResult {
  const outcome = parseImportedMcpSnippet(source, { fallbackName: current.name });
  if (!outcome.ok) return { ok: false, error: outcome.error };
  const next = applyImportedMcpToDraft(outcome, current, { isNewServer: isNew });
  return {
    ok: true,
    draft: {
      ...MCP_DRAFT_OAUTH_UNSET,
      ...current,
      name: next.name,
      type: next.type === "remote" ? "remote" : "local",
      command: next.command ?? [],
      cwd: next.cwd ?? "",
      url: next.url ?? "",
      environment: next.environment ?? [],
      headers: next.headers ?? [],
      timeoutStartup: next.timeoutStartup ?? "",
      timeoutCatalog: next.timeoutCatalog ?? "",
      timeoutExecution: next.timeoutExecution ?? "",
      codemode: next.codemode ?? "default",
      pool: next.pool ?? "default",
      disabled: next.disabled === true,
      protocol: next.protocol ?? "auto",
      oauthAuthServerMetadataUrl: next.oauthAuthServerMetadataUrl ?? "",
    },
  };
}

const refreshStatus = async (directory: string | null, silent: boolean) => {
  try {
    await useMcpStore.getState().refresh({ directory, silent });
  } catch (error) {
    if (!silent) toast.error(error instanceof Error ? error.message : t("settings.mcp.page.toast.refreshStatusFailed"));
  }
};

const changeConnection: NonNullable<McpPageProps["changeConnection"]> = async (name, directory, mode) => {
  const store = useMcpStore.getState();
  if (mode === "test") {
    const result = await store.testConnection(name, directory);
    return { status: result.status?.status.status, error: readMcpStatusError(result.status) || result.error, warning: result.warning };
  }
  if (mode === "disconnect") {
    await store.disconnect(name, directory);
    return {};
  }
  await store.connect(name, directory);
  await store.refresh({ directory, silent: true });
  const next = useMcpStore.getState().getStatusForDirectory(directory)[name];
  return { status: next?.status.status, error: readMcpStatusError(next) };
};

export function McpPageHost(props: { testID?: string }) {
  const target = settingsTargetHost("opencode");
  const directory = computed(() => target.target().routeDirectory);
  const selectedName = select(useMcpConfigStore, (state) => state.selectedMcpName);
  const mcpDraft = select(useMcpConfigStore, (state) => state.mcpDraft);
  const servers = select(useMcpConfigStore, (state) => selectMcpServersForDirectory(state, directory()));
  const configsLoaded = select(useMcpConfigStore, (state) => hasLoadedMcpConfigsForDirectory(state, directory()));
  const mcpStatus = select(useMcpStore, (state) => state.getStatusForDirectory(directory()));
  const diagnostics = select(useMcpStore, (state) => state.getDiagnosticForDirectory(directory()));
  effect(() => {
    const current = directory();
    const selected = selectedName();
    untracked(() => {
      if (selected) return;
      void useMcpStore.getState().ensureFresh({ directory: current, silent: true, maxAgeMs: 60_000 });
    });
  });
  const policy = useHook(() => useIntegrationPolicyState(directory()));
  const mcpApps = useHook(() => useExperimentalFlagSetting(MCP_APPS_SETTING, () => undefined), [provide(SettingsDirectoryContext, () => directory())]);

  cleanup(() => {
    const store = useMcpConfigStore.getState();
    store.setSelectedMcp(null);
    store.setMcpDraft(null);
  });

  const selectedServer = computed(() => {
    servers();
    const name = selectedName();
    return name ? useMcpConfigStore.getState().getMcpByName(name, directory()) ?? null : null;
  });
  const isNew = computed(() => {
    const draft = mcpDraft();
    return Boolean(draft && draft.name === selectedName() && !selectedServer());
  });
  const server = computed((): McpPageServer | null => {
    const existing = selectedServer();
    if (existing) return { draft: draftOf(existing), isNew: false, legacy: existing.legacy === true, path: existing.path };
    const draft = mcpDraft();
    return isNew() && draft ? { draft, isNew: true } : null;
  });

  const runtimeStatus = computed(() => {
    const name = selectedName();
    return name ? mcpStatus()[name] : undefined;
  });
  const oauthConfigured = computed(() => {
    const existing = selectedServer();
    return existing?.type === "remote" && existing.oauth !== false;
  });
  const oauthIntegration = useHook(() => useMcpOAuthIntegration(
    selectedName() ?? "",
    directory(),
    runtimeStatus()?.status.status === "failed" || oauthConfigured(),
  ));
  const reconnectAllowed = signal(false);
  const reconnect = useHook(() => useMcpSavedOAuthReconnect(
    buildMcpRuntimeActionKey(selectedName(), directory()),
    directory(),
    runtimeStatus(),
    oauthIntegration(),
    oauthConfigured() && reconnectAllowed(),
  ));

  const runtime = computed((): NonNullable<McpPageProps["runtime"]> => {
    const name = selectedName();
    const status = runtimeStatus();
    const diagnostic = name ? diagnostics()[name] : undefined;
    return {
      rawStatus: status?.status.status,
      status: status ? status.status.status : diagnostic?.status,
      error: status ? readMcpStatusError(status) : diagnostic?.error,
      blocked: name ? policy().isBlocked(`mcp:${name}`) : false,
      policyReady: policy().status === "ready",
      oauthConfigured: oauthConfigured(),
      oauthMethods: getMcpOAuthMethods(oauthIntegration() ?? undefined).length,
      reconnecting: reconnect().reconnecting,
    };
  });

  const isRemoteDirectory = computed(() => {
    const current = directory();
    return current !== null && locationOf(current).kind === "node";
  });

  const config = useMcpConfigStore.getState();
  const hasServer = computed(() => server() !== null);
  const Editor = () => (
    <McpPage
      testID={props.testID}
      server={server()}
      directory={directory()}
      runtimeKey={getRuntimeKey()}
      runtime={runtime()}
      hasCheckout={hasSettingsCheckout(directory())}
      isRemoteDirectory={isRemoteDirectory()}
      names={servers().map((entry) => entry.name)}
      mutations={{ createMcp: config.createMcp, updateMcp: config.updateMcp, deleteMcp: config.deleteMcp }}
      onBack={() => {
        const store = useMcpConfigStore.getState();
        store.setMcpDraft(null);
        store.setSelectedMcp(null);
      }}
      onCreated={(name) => {
        const store = useMcpConfigStore.getState();
        store.setMcpDraft(null);
        store.setSelectedMcp(name);
      }}
      refreshStatus={refreshStatus}
      changeConnection={changeConnection}
      automaticReconnectAllowed={(allowed) => reconnectAllowed.set(allowed)}
      skipReconnect={() => reconnect().skipReconnect()}
      importDraft={importDraft}
    />
  );
  const Grid = () => (
    <McpGrid
      testID={props.testID}
      settingsDirectory={directory()}
      servers={servers()}
      configsLoaded={configsLoaded()}
      mcpStatus={mcpStatus()}
      mcpApps={mcpApps()}
      isBlocked={(resource) => policy().isBlocked(resource)}
      refreshStatus={(options) => useMcpStore.getState().refresh(options)}
      getErrorForDirectory={(current) => useMcpStore.getState().getErrorForDirectory(current)}
      setSelectedMcp={config.setSelectedMcp}
      setMcpDraft={config.setMcpDraft}
      loadMcpConfigs={config.loadMcpConfigs}
      deleteMcp={config.deleteMcp}
      projectSelector={target.projectSelector()}
    />
  );
  return () => (hasServer() ? <Editor /> : <Grid />);
}
