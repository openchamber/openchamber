import { cleanup, computed, effect, signal, Text, untracked, View } from "nsh";

import { MCP_DRAFT_OAUTH_UNSET } from "@/components/sections/mcp/mcpDraft";
import type { McpServerStatus } from "@/lib/opencode/model";
import { rankByQuery } from "@/lib/search/fuzzySearch";
import type { selectMcpServersForDirectory, useMcpConfigStore } from "@/stores/useMcpConfigStore";
import type { useMcpStore } from "@/stores/useMcpStore";

import { t } from "../lib/i18n";
import { SettingsCheckboxRow } from "./settings-section";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { rowTooltip } from "./row-tooltip";
import { SETTINGS_CARD_GRID_CLASS, SettingsAddCard, SettingsCard, SettingsCardChip, SettingsCardIcon, SettingsCardPill, SettingsCardToolbar } from "./settings-cards";
import { SettingsPageLayout } from "./settings-page-layout";
import { SettingsProjectSelector } from "./settings-project-selector";
import { toast } from "./toast";

type Config = ReturnType<typeof useMcpConfigStore.getState>;
type Runtime = ReturnType<typeof useMcpStore.getState>;
type DeleteTarget = { name: string; directory: string | null };

export type McpGridProps = Partial<Pick<Config, "setSelectedMcp" | "setMcpDraft" | "loadMcpConfigs" | "deleteMcp">> & {
  settingsDirectory?: string | null;
  servers?: readonly ReturnType<typeof selectMcpServersForDirectory>[number][];
  configsLoaded?: boolean;
  mcpStatus?: Readonly<Record<string, McpServerStatus>>;
  isBlocked?: (resource: string) => boolean;
  refreshStatus?: Runtime["refresh"];
  getErrorForDirectory?: Runtime["getErrorForDirectory"];
  projectSelector?: Parameters<typeof SettingsProjectSelector>[0];
  initialQuery?: string;
  mcpApps?: { enabled: boolean | null; save: (next: boolean) => Promise<void> };
  testID?: string;
};

const nextServerName = (existing: readonly { name: string }[]): string => {
  const taken = new Set(existing.map(({ name }) => name));
  const base = "new-mcp-server";
  if (!taken.has(base)) return base;
  let suffix = 1;
  while (taken.has(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
};

function StatusPill(props: { status?: McpServerStatus["status"]["status"]; enabled: boolean; blocked: boolean }) {
  return () => {
    if (props.blocked) return <SettingsCardPill tone="warning">{t("settings.mcp.grid.status.blockedByPolicy")}</SettingsCardPill>;
    if (!props.enabled) return <SettingsCardPill tone="neutral">{t("settings.mcp.grid.status.disabled")}</SettingsCardPill>;
    switch (props.status) {
      case "connected": return <SettingsCardPill tone="success">{t("settings.mcp.page.status.label.connected")}</SettingsCardPill>;
      case "failed": return <SettingsCardPill tone="error">{t("settings.mcp.page.status.label.failed")}</SettingsCardPill>;
      case "needs_auth": return <SettingsCardPill tone="warning">{t("settings.mcp.page.status.label.needsAuth")}</SettingsCardPill>;
      case "pending": return <SettingsCardPill tone="neutral">{t("settings.mcp.grid.status.pending")}</SettingsCardPill>;
      default: return null;
    }
  };
}

export function McpGrid(props: McpGridProps) {
  const query = signal(props.initialQuery ?? "");
  const configFailed = signal(false);
  const isRefreshing = signal(false);
  const isDeleting = signal(false);
  const deleteTarget = signal<DeleteTarget | null>(null);
  const directory = () => props.settingsDirectory ?? null;
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  let mounted = true;
  cleanup(() => { mounted = false; });

  effect(() => {
    const currentDirectory = directory();
    const load = props.loadMcpConfigs;
    let current = true;
    const target = untracked(deleteTarget);
    if (target && target.directory !== currentDirectory && !untracked(isDeleting)) deleteTarget.set(null);
    configFailed.set(false);
    if (load) void load({ directory: currentDirectory }).then(
      (ok) => { if (current) configFailed.set(!ok); },
      () => { if (current) configFailed.set(true); },
    );
    return () => { current = false; };
  });
  const handleRefresh = async () => {
    if (isRefreshing()) return;
    const owner = directory();
    isRefreshing.set(true);
    const minSpin = new Promise<void>((resolve) => { setTimeout(resolve, 500); });
    try {
      await Promise.all([props.refreshStatus?.({ directory: owner, silent: true }), minSpin]);
      const error = props.getErrorForDirectory?.(owner);
      if (error && mounted && directory() === owner) toast.error(error);
    } catch {
      if (mounted && directory() === owner) toast.error(t("common.unavailable"));
    } finally {
      if (mounted) isRefreshing.set(false);
    }
  };
  const create = () => {
    const name = nextServerName(props.servers ?? []);
    props.setMcpDraft?.({
      name, scope: "user", type: "local", command: [], url: "", environment: [], headers: [],
      ...MCP_DRAFT_OAUTH_UNSET, oauthAuthServerMetadataUrl: "", protocol: "auto", timeoutStartup: "", timeoutCatalog: "",
      timeoutExecution: "", codemode: "default", disabled: false,
    });
    props.setSelectedMcp?.(name);
  };
  const handleDelete = async () => {
    const target = deleteTarget();
    if (!target || isDeleting()) return;
    isDeleting.set(true);
    try {
      const result = await props.deleteMcp?.(target.name, target.directory);
      if (!mounted) return;
      if (!result?.ok) {
        toast.error(t("settings.mcp.page.toast.deleteFailed"));
        return;
      }
      if (result.reloadFailed) {
        toast.warning(result.message || t("settings.mcp.page.toast.serverDeletedReloadFailed", { name: target.name }), {
          description: result.warning || t("settings.mcp.page.toast.refreshListIfStale"),
        });
      } else {
        toast.success(result.message || t("settings.mcp.page.toast.serverDeleted", { name: target.name }));
      }
      deleteTarget.set(null);
    } catch {
      if (mounted) toast.error(t("settings.mcp.page.toast.deleteFailed"));
    } finally {
      if (mounted) isDeleting.set(false);
    }
  };
  const rows = computed(() => {
    const configured = props.servers ?? [];
    const names = new Set(configured.map(({ name }) => name));
    const discovered = props.configsLoaded || configFailed()
      ? Object.values(props.mcpStatus ?? {}).filter(({ name }) => !names.has(name)) : [];
    return [
      ...configured.map((server) => ({ kind: "config" as const, server })),
      ...discovered.map((server) => ({ kind: "runtime" as const, server })),
    ];
  });
  const filtered = computed(() => rankByQuery(rows(), query(), (row) => [
    row.server.name,
    row.kind === "config" ? row.server.type === "local" ? row.server.command?.join(" ") ?? "" : row.server.url ?? "" : "",
  ]));
  const currentDelete = () => {
    const target = deleteTarget();
    return target?.directory === directory() || isDeleting() ? target : null;
  };
  const refreshLabel = t("settings.mcp.sidebar.actions.refreshStatusAria");
  return (
    <View testID={props.testID} class="h-full min-h-0">
      <SettingsPageLayout title={t("settings.page.mcp.title")} namedBySidebar>
        <SettingsCardToolbar
          search={rows().length > 0 ? { value: query(), onChange: query.set, placeholder: t("settings.mcp.grid.searchPlaceholder") } : null}
          testID={id("toolbar")}
          actions={(
            <>
              <View tooltip={rowTooltip(<Text>{t("settings.mcp.sidebar.actions.refreshStatusTitle")}</Text>)}>
                <Button
                  testID={id("refresh")}
                  variant="ghost"
                  size="sm"
                  class="w-7 shrink-0 px-0 text-muted-foreground"
                  disabled={isRefreshing()}
                  onPress={() => { void handleRefresh(); }}
                  accessibilityLabel={refreshLabel}
                >
                  <Icon name="refresh" class={`size-4 ${isRefreshing() ? "animate-spin" : ""}`} />
                </Button>
              </View>
              <SettingsProjectSelector {...props.projectSelector} className="min-w-0 w-56" />
            </>
          )}
        />
        {() => configFailed() ? (
          <Text testID={id("unavailable")} accessibilityLiveRegion="polite">{t("common.unavailable")}</Text>
        ) : rows().length === 0 ? (
          <Text testID={id("empty")} class="py-6 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("settings.mcp.grid.empty")}</Text>
        ) : filtered().length === 0 ? (
          <Text testID={id("no-matches")} class="py-6 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("settings.mcp.grid.noMatches", { query: query().trim() })}</Text>
        ) : null}
        <View testID={id("cards")} class={SETTINGS_CARD_GRID_CLASS}>
          {() => query().trim() || configFailed() ? null : (
            <SettingsAddCard
              testID={id("add")}
              label={t("settings.mcp.sidebar.actions.addServerTitle")}
              hint={t("settings.mcp.grid.addHint")}
              onClick={create}
              settingsItem="mcp.create"
            />
          )}
          {() => filtered().map((row) => {
            const { server } = row;
            const blocked = () => props.isBlocked?.(`mcp:${server.name}`) ?? false;
            if (row.kind === "runtime") return (
              <SettingsCard
                testID={id(`row-${server.name}`)}
                title={server.name}
                icon={<SettingsCardIcon name="server" />}
                badges={<StatusPill status={row.server.status.status} enabled={row.server.status.status !== "disabled"} blocked={blocked()} />}
                muted={row.server.status.status === "disabled" || blocked()}
                footer={<SettingsCardChip>{t("settings.mcp.grid.runtimeProvided")}</SettingsCardChip>}
              />
            );
            const config = row.server;
            const enabled = config.disabled !== true;
            const local = config.type === "local";
            return (
              <SettingsCard
                testID={id(`row-${config.name}`)}
                icon={<SettingsCardIcon name={local ? "server" : "global"} />}
                title={config.name}
                subtitle={(config.type === "local" ? config.command?.join(" ") : config.url) || undefined}
                badges={<StatusPill status={props.mcpStatus?.[config.name]?.status.status} enabled={enabled} blocked={blocked()} />}
                muted={!enabled || blocked()}
                footer={(
                  <>
                    <Text>{t(local ? "settings.mcp.sidebar.serverType.localTitle" : "settings.mcp.sidebar.serverType.remoteTitle")}</Text>
                    {config.scope === "project" ? <SettingsCardChip>{t("settings.mcp.grid.scope.project")}</SettingsCardChip> : null}
                  </>
                )}
                onOpen={() => { props.setMcpDraft?.(null); props.setSelectedMcp?.(config.name); }}
                actionsLabel={t("settings.mcp.grid.actionsAria", { name: config.name })}
                actions={[{
                  testID: id(`row-${config.name}-delete`),
                  label: t("settings.common.actions.delete"),
                  icon: "delete-bin",
                  destructive: true,
                  onSelect: () => deleteTarget.set({ name: config.name, directory: directory() }),
                }]}
              />
            );
          })}
        </View>
        <View class="mt-6">
          <SettingsCheckboxRow
            testID={id("mcp-apps")}
            settingsItem="mcp.apps"
            checked={props.mcpApps?.enabled ?? false}
            disabled={props.mcpApps?.enabled == null}
            onChange={(checked: boolean) => { void props.mcpApps?.save(checked); }}
            label={t("settings.mcp.grid.mcpApps")}
            info={t("settings.mcp.grid.mcpAppsInfo")}
          />
        </View>
        <Dialog open={currentDelete() !== null} onOpenChange={(open) => { if (!open && !isDeleting()) deleteTarget.set(null); }}>
          <DialogContent testID={id("delete-dialog")} class="max-w-md" closeOnEscape={!isDeleting()} closeOnBackdropPress={!isDeleting()}>
            <DialogHeader>
              <DialogTitle>{t("settings.mcp.page.deleteDialog.title", { name: currentDelete()?.name ?? "" })}</DialogTitle>
              <DialogDescription>{`${t("settings.mcp.page.deleteDialog.descriptionPrefix")} opencode.json. ${t("settings.mcp.page.deleteDialog.descriptionSuffix")}`}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button testID={id("cancel-delete")} variant="outline" size="sm" label={t("settings.common.actions.cancel")} disabled={isDeleting()} onPress={() => deleteTarget.set(null)} />
              <Button testID={id("confirm-delete")} variant="destructive" size="sm" label={t(isDeleting() ? "settings.mcp.page.actions.deleting" : "settings.common.actions.delete")} disabled={isDeleting()} onPress={() => { void handleDelete(); }} />
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </SettingsPageLayout>
    </View>
  );
}
