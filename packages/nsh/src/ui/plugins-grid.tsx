import { computed, effect, Image, signal, Text, View } from "nsh";

import { pluginDisplayName } from "@/components/sections/plugins/pluginDisplayName";
import { configEntryRuntimeTarget, findRuntimeMatches, pluginFileRuntimeTarget, resolveLoadState, resolveUpdateFlag } from "@/components/sections/plugins/pluginLoadState";
import type { PluginRuntimeTarget } from "@/components/sections/plugins/pluginLoadState";
import type { useIntegrationPolicyState } from "@/components/sections/shared/useIntegrationPolicyBlock";
import type { PluginRuntimeInfo } from "@/lib/opencode/plugins";
import { rankByQuery } from "@/lib/search/fuzzySearch";
import type { PluginEntry, PluginFile, RegistryResult } from "@/stores/usePluginsStore";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { icons } from "./icons";
import { SETTINGS_CARD_GRID_CLASS, SettingsAddCard, SettingsCard, SettingsCardChip, SettingsCardIcon, SettingsCardPill, SettingsCardToolbar } from "./settings-cards";
import type { SettingsCardAction } from "./settings-cards";
import { SettingsInfoHint } from "./settings-info-hint";
import { SettingsPageLayout } from "./settings-page-layout";
import { SettingsProjectSelector } from "./settings-project-selector";
import type { SettingsProjectSelectorProps } from "./settings-project-selector";
import { SETTINGS_DESCRIPTION_CLASS } from "./settings-section";
import { Switch } from "./switch";
import { toast } from "./toast";

export type PluginDeleteTarget = { kind: "entry" | "file"; id: string; label: string };
type PluginEnabledResult = { ok: boolean; switchOverridden?: boolean; requiresManualRestart?: boolean };
type Policy = ReturnType<typeof useIntegrationPolicyState>;
type PluginData = {
  entries: readonly PluginEntry[];
  files: readonly PluginFile[];
  setSelected: (id: string) => void;
  loadPlugins: (options?: { force?: boolean }) => Promise<boolean>;
  loadRegistryInfo: (options: { force: boolean }) => Promise<boolean>;
  checkUpdates: () => Promise<boolean>;
  isLoadingRegistry: boolean;
  isCheckingUpdates: boolean;
  runtime: { kind: "idle" } | { kind: "failed"; scope: string } | { kind: "ready"; scope: string; plugins: PluginRuntimeInfo[] };
  runtimeScope: string;
  registryFor: (entry: PluginEntry) => RegistryResult | undefined;
  packageIsUpdating: (target: string) => boolean;
  updateToLatest: (id: string) => Promise<{ ok: boolean }>;
  updatePackage: (target: string) => Promise<boolean>;
  setEntryEnabled: (id: string, enabled: boolean) => Promise<PluginEnabledResult>;
  setFileEnabled: (id: string, enabled: boolean) => Promise<PluginEnabledResult>;
  bumpPolicyRevision: () => void;
  policy: Policy;
};

export interface PluginsGridProps {
  onAdd: () => void;
  onDelete: (target: PluginDeleteTarget) => void;
  data?: PluginData;
  projectSelector?: SettingsProjectSelectorProps;
  testID?: string;
}

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const ENTRY_ICON = { control: "equalizer-2", npm: "code-box", path: "folder", git: "git-branch" } as const;
const ENTRY_KIND = { npm: "settings.plugins.sidebar.kind.npm", path: "settings.plugins.sidebar.kind.path", git: "settings.plugins.sidebar.kind.git" } as const;
const INVALID_KINDS = new Set(["npm-missing-package", "npm-missing-version", "npm-malformed", "path-missing", "path-unreadable"]);
const part = (root: string | undefined, name: string) => root ? `${root}-${name}` : undefined;

type GridItem = { kind: "entry"; entry: PluginEntry } | { kind: "file"; file: PluginFile };

const kindLabel = (entry: PluginEntry) => entry.parsedKind === "control"
  ? t(entry.spec.startsWith("-") ? "settings.plugins.sidebar.kind.disableRule" : "settings.plugins.sidebar.kind.enableRule")
  : t(ENTRY_KIND[entry.parsedKind]);

function PluginPills(props: { target: PluginRuntimeTarget | null; runtime: readonly PluginRuntimeInfo[] | null; registry?: RegistryResult; packageRunning: boolean }) {
  const known = () => props.target !== null && props.runtime !== null;
  const matches = computed(() => props.target && props.runtime ? findRuntimeMatches(props.target, props.runtime) : []);
  const load = () => resolveLoadState(matches());
  const update = () => resolveUpdateFlag(matches());
  const invalid = () => INVALID_KINDS.has(props.registry?.kind ?? "");
  const updating = () => known() && (update() === "updating" || props.packageRunning);
  const available = () => !updating() && ((props.registry?.kind === "npm-ok" && props.registry.hasUpdate) || (known() && update() === "available"));
  return (
    <>
      {invalid() ? <SettingsCardPill tone="error">{t("settings.plugins.registry.banner.invalid.title")}</SettingsCardPill> : null}
      {known() && !invalid() ? (
        updating() ? <SettingsCardPill tone="neutral">{t("settings.plugins.update.running")}</SettingsCardPill>
          : load().kind === "failed" ? <SettingsCardPill tone="error">{t("settings.plugins.status.failed.title")}</SettingsCardPill>
          : load().kind === "notReported" ? <SettingsCardPill tone="neutral">{t("settings.plugins.status.notReported.title")}</SettingsCardPill>
          : <SettingsCardPill tone="success">{t("settings.plugins.status.loaded")}</SettingsCardPill>
      ) : null}
      {available() ? <SettingsCardPill tone="info">{t("settings.plugins.update.available.title")}</SettingsCardPill> : null}
    </>
  );
}

export function PluginsGrid(props: PluginsGridProps) {
  const query = signal("");
  const refreshingHere = signal(false);
  const pending = signal<ReadonlySet<string>>(new Set());
  const refreshing = () => refreshingHere() || props.data?.isLoadingRegistry === true || props.data?.isCheckingUpdates === true;
  const runtime = () => {
    const data = props.data;
    return data?.runtime.kind === "ready" && data.runtime.scope === data.runtimeScope ? data.runtime.plugins : null;
  };
  const unavailable = () => {
    const data = props.data;
    return data?.runtime.kind === "failed" && data.runtime.scope === data.runtimeScope;
  };
  const changePending = (id: string, active: boolean) => {
    const next = new Set(pending());
    if (active) next.add(id);
    else next.delete(id);
    pending.set(next);
  };
  const targets = computed(() => {
    const map = new Map<string, PluginRuntimeTarget | null>();
    for (const entry of props.data?.entries ?? []) map.set(entry.id, entry.parsedKind === "control" ? null : configEntryRuntimeTarget(entry.spec, entry.sourcePath));
    for (const file of props.data?.files ?? []) map.set(file.id, pluginFileRuntimeTarget(file.absolutePath));
    return map;
  });
  const items = computed(() => {
    const entries = props.data?.entries ?? [];
    const files = props.data?.files ?? [];
    const declared = new Map<string, Set<string | undefined>>();
    for (const entry of entries) {
      const target = entry.resolvedPath ? pluginFileRuntimeTarget(entry.resolvedPath) : targets().get(entry.id);
      if (target?.kind !== "local") continue;
      const resources = declared.get(target.path) ?? new Set<string | undefined>();
      resources.add(entry.policyResource);
      declared.set(target.path, resources);
    }
    const visibleFiles = files.filter((file) => {
      if (file.kind !== "package") return true;
      const target = pluginFileRuntimeTarget(file.resolvedPath ?? file.absolutePath);
      if (target?.kind !== "local") return true;
      const resources = declared.get(target.path);
      return !resources || !!file.policyResource && !resources.has(undefined) && !resources.has(file.policyResource);
    });
    return [...entries.map((entry): GridItem => ({ kind: "entry", entry })), ...visibleFiles.map((file): GridItem => ({ kind: "file", file }))];
  });
  const filtered = computed(() => rankByQuery(items(), query(), (item) => item.kind === "entry"
    ? [pluginDisplayName(item.entry.spec), item.entry.spec] : [item.file.fileName, item.file.absolutePath ?? ""]));

  effect(() => {
    const load = props.data?.loadPlugins;
    if (load) void load();
  });

  const handleRefresh = async () => {
    const data = props.data;
    if (!data || refreshing()) return;
    refreshingHere.set(true);
    toast.info(t("settings.plugins.toast.refreshing"));
    data.bumpPolicyRevision();
    try {
      const [registryOk, checkOk] = await Promise.all([
        data.loadRegistryInfo({ force: true }).catch(() => false),
        data.checkUpdates().catch(() => false),
      ]);
      if (!registryOk) toast.error(t("settings.plugins.toast.refreshFailed"));
      if (!checkOk) toast.error(t("settings.plugins.toast.checkFailed"));
    } finally {
      refreshingHere.set(false);
    }
  };

  async function toggle(id: string, enabled: boolean, kind: GridItem["kind"]) {
    const data = props.data;
    if (!data || pending().has(id)) return;
    const setEnabled = kind === "entry" ? data.setEntryEnabled : data.setFileEnabled;
    changePending(id, true);
    try {
      const result = await setEnabled(id, enabled).catch((): PluginEnabledResult => ({ ok: false }));
      if (result.switchOverridden) {
        toast.error(t("settings.plugins.switch.overriddenByConfig"));
        void data.loadPlugins({ force: true });
      } else if (!result.ok) {
        toast.error(t("settings.plugins.switch.toast.failed"));
      } else {
        if (result.requiresManualRestart) toast.info(t("settings.openchamber.opencodeCli.restart.manualRequired"));
        data.bumpPolicyRevision();
      }
    } finally {
      changePending(id, false);
    }
  }

  const switchState = (item: PluginEntry | PluginFile) => {
    const policy = props.data?.policy;
    const resource = item.policyResource;
    const off = item.switchState === "off";
    const blocked = !!resource && (policy?.hasRead
      ? off || item.switchState === "unreadable" ? policy.isBlocked(resource) : policy.isBlockedByRule(resource)
      : off);
    const overridden = item.switchState === "overridden"
      || (off && resource !== undefined && policy?.status === "ready" && policy.isAllowedByRule(resource));
    const hint = (() => {
      if (policy?.status === "error") return t("settings.plugins.status.unknown.description");
      if (!resource) return t("settings.plugins.switch.unavailable");
      if (item.switchState === "unavailable") return t("settings.plugins.switch.notAvailable");
      if (item.switchState === "unreadable") return t("settings.plugins.switch.unreadable");
      if (overridden) return t("settings.plugins.switch.overriddenByConfig");
      if (policy?.status === "ready" && blocked && !off) return t("settings.plugins.switch.blockedByConfig");
      return null;
    })();
    return {
      hint, off, blocked, checked: overridden || (!blocked && !off),
      disabled: pending().has(item.id) || !resource || policy?.status !== "ready" || item.switchState === "unavailable" || item.switchState === "unreadable" || overridden || (blocked && !off),
    };
  };
  const switchControl = (item: PluginEntry | PluginFile, name: string, kind: GridItem["kind"]) => (
    <View class="flex-row items-center gap-1">
      {(() => {
        const hint = switchState(item).hint;
        return hint ? <SettingsInfoHint testID={part(props.testID, `${item.id}-hint`)} contentClassName="max-w-64">{hint}</SettingsInfoHint> : null;
      })()}
      <Switch
        testID={part(props.testID, `${item.id}-switch`)}
        checked={switchState(item).checked}
        disabled={switchState(item).disabled}
        onChange={() => {
          const state = switchState(item);
          if (!state.disabled) void toggle(item.id, state.off, kind);
        }}
        label={`${name}: ${t("settings.plugins.switch.label")}`}
      />
    </View>
  );
  const entryActions = (entry: PluginEntry): SettingsCardAction[] => {
    const data = props.data;
    const actions: SettingsCardAction[] = [];
    const info = data?.registryFor(entry);
    const target = targets().get(entry.id);
    const inventory = runtime();
    if (info?.kind === "npm-ok" && info.hasUpdate && info.latestVersion) {
      const latest = info.latestVersion;
      actions.push({
        label: t("settings.plugins.registry.banner.updateAvailable.action", { latest }), icon: "arrow-up-s",
        onSelect: () => {
          void data?.updateToLatest(entry.id).then(({ ok }) => ok
            ? toast.success(t("settings.plugins.toast.updatedToLatest", { version: latest }))
            : toast.error(t("settings.plugins.toast.refreshFailed")));
        },
      });
    } else if (target?.kind === "package" && inventory && !data?.packageIsUpdating(target.target)
      && resolveUpdateFlag(findRuntimeMatches(target, inventory)) === "available") {
      actions.push({
        label: t("settings.plugins.update.action"), icon: "arrow-up-s",
        onSelect: () => {
          void data?.updatePackage(target.target).then((ok) => ok
            ? toast.success(t("settings.plugins.update.toast.done", { name: entry.spec }))
            : toast.error(t("settings.plugins.update.toast.failed", { name: entry.spec })));
        },
      });
    }
    actions.push({
      label: t("settings.common.actions.delete"), icon: "delete-bin", destructive: true,
      onSelect: () => props.onDelete({ kind: "entry", id: entry.id, label: entry.spec }),
    });
    return actions;
  };
  const pills = (id: string, registry?: RegistryResult) => {
    const target = targets().get(id) ?? null;
    return <PluginPills target={target} runtime={runtime()} registry={registry} packageRunning={target?.kind === "package" && props.data?.packageIsUpdating(target.target) === true} />;
  };

  return (
    <SettingsPageLayout testID={props.testID} title={t("settings.page.plugins.title")} namedBySidebar>
      <SettingsCardToolbar
        search={items().length ? { value: query(), onChange: query.set, placeholder: t("settings.plugins.grid.searchPlaceholder"), testID: part(props.testID, "search") } : null}
        actions={(
          <>
            <Button variant="ghost" size="sm" class="w-7 shrink-0 px-0 text-muted-foreground" onPress={() => void handleRefresh()} disabled={refreshing()} accessibilityLabel={t("settings.plugins.sidebar.actions.refresh")} testID={part(props.testID, "refresh")}>
              <Icon name="refresh" class={cx("size-4 tint-current", refreshing() && "animate-spin")} accessibilityElementsHidden />
            </Button>
            <SettingsProjectSelector {...props.projectSelector} className="min-w-0 w-56" />
          </>
        )}
      />
      {unavailable() ? (
        <View testID={part(props.testID, "unavailable")} accessibilityLiveRegion="polite" class={cx(META, "mb-3 flex-row items-center gap-1 text-muted-foreground")}>
          <Image src={icons.question} class="size-3.5 tint-current" accessibilityElementsHidden />
          <Text>{t("settings.plugins.status.sidebar.unavailable")}</Text>
        </View>
      ) : null}
      <Text class={cx(SETTINGS_DESCRIPTION_CLASS, "mb-4")}>{t("settings.plugins.grid.description")}</Text>
      {!items().length || !filtered().length ? (
        <Text testID={part(props.testID, "empty")} class={cx(META, "py-6 text-muted-foreground")}>{items().length ? t("settings.plugins.grid.noMatches", { query: query().trim() }) : t("settings.plugins.grid.empty")}</Text>
      ) : null}
      <View class={SETTINGS_CARD_GRID_CLASS}>
        {!query().trim() ? <SettingsAddCard testID={part(props.testID, "add")} label={t("settings.plugins.sidebar.actions.addTitle")} hint={t("settings.plugins.grid.addHint")} settingsItem="plugins.create" onClick={props.onAdd} /> : null}
        {filtered().map((item) => {
          if (item.kind === "entry") {
            const { entry } = item;
            const name = pluginDisplayName(entry.spec);
            return (
              <SettingsCard testID={part(props.testID, entry.id)} title={name} subtitle={name === entry.spec ? undefined : entry.spec} icon={<SettingsCardIcon name={ENTRY_ICON[entry.parsedKind]} />}
                muted={switchState(entry).blocked} badges={pills(entry.id, props.data?.registryFor(entry))}
                footer={<><Text>{kindLabel(entry)}</Text>{entry.scope === "project" ? <SettingsCardChip>{t("settings.plugins.grid.scope.project")}</SettingsCardChip> : null}</>}
                onOpen={entry.parsedKind === "control" ? undefined : () => props.data?.setSelected(entry.id)}
                actionsLabel={t("settings.plugins.grid.actionsAria", { name: entry.spec })} actions={entryActions(entry)}
                control={entry.parsedKind === "control" ? undefined : switchControl(entry, name, "entry")}
              />
            );
          }
          const { file } = item;
          const displayOnly = file.kind === "package";
          return (
            <SettingsCard testID={part(props.testID, file.id)} title={file.fileName} icon={<SettingsCardIcon name={displayOnly ? "folder" : "file-text"} />}
              muted={switchState(file).blocked} badges={pills(file.id)}
              footer={<><Text>{t(displayOnly ? "settings.plugins.sidebar.kind.package" : "settings.plugins.sidebar.kind.file")}</Text>{file.scope === "project" ? <SettingsCardChip>{t("settings.plugins.grid.scope.project")}</SettingsCardChip> : null}</>}
              onOpen={displayOnly ? undefined : () => props.data?.setSelected(file.id)}
              actionsLabel={t("settings.plugins.grid.actionsAria", { name: file.fileName })}
              actions={displayOnly ? undefined : [{ label: t("settings.common.actions.delete"), icon: "delete-bin", destructive: true, onSelect: () => props.onDelete({ kind: "file", id: file.id, label: file.fileName }) }]}
              control={switchControl(file, file.fileName, "file")}
            />
          );
        })}
      </View>
    </SettingsPageLayout>
  );
}
