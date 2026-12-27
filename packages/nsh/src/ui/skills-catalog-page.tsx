import { computed, effect, keymap, signal, Text, untracked, View } from "nsh";
import type { InputRef, JSX } from "nsh";
import { Input } from "nsh/base";

import { skillCatalogUrl } from "@/components/sections/skills/catalog/skillCatalogUrl";
import type { SkillsCatalogItem, SkillsCatalogSource } from "@/lib/api/types";
import { rankByQuery } from "@/lib/search/fuzzySearch";
import type { useSkillsCatalogStore } from "@/stores/useSkillsCatalogStore";
import type { useSkillsStore } from "@/stores/useSkillsStore";

import { openUrl } from "../host/open-url";
import { AddCatalogDialog } from "./add-catalog-dialog";
import type { AddCatalogDialogProps } from "./add-catalog-dialog";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { FIELD_SURFACE, FieldEdges } from "./input/input";
import { InstallSkillDialog } from "./install-skill-dialog";
import type { InstallSkillDialogProps } from "./install-skill-dialog";
import { liveProps } from "./live-props";
import { settingsAnchor } from "./settings-anchors";
import { SettingsPageLayout } from "./settings-page-layout";
import { SettingsProjectSelector } from "./settings-project-selector";
import type { SettingsProjectSelectorProps } from "./settings-project-selector";
import { SettingsAnchorView, SettingsSection } from "./settings-section";
import { SkillsCatalogRows } from "./skills-catalog-rows";
import { SortableTabsStrip } from "./sortable-tabs-strip";
import { toast } from "./toast";
import { Tooltip, TooltipContent } from "./tooltip";
import { currentIntlLocale, t } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";

export type SkillsMode = "manual" | "external";
export type SkillsCatalogModel = Pick<ReturnType<typeof useSkillsCatalogStore.getState>, "sources" | "itemsBySource" | "selectedSourceId" | "setSelectedSource" | "loadCatalog" | "loadSource" | "isLoadingCatalog" | "isLoadingSource" | "loadedSourceIds" | "lastCatalogError">;
export type SkillsCatalogPageProps = {
  mode: SkillsMode;
  onModeChange: (mode: SkillsMode) => void;
  showModeTabs?: boolean;
  catalog?: SkillsCatalogModel;
  settingsDirectory?: string | null;
  hasCheckout?: boolean;
  projectSelector?: SettingsProjectSelectorProps;
  deleteSkill?: ReturnType<typeof useSkillsStore.getState>["deleteSkill"];
  saveRemovedCatalog?: (id: string, directory: string | null) => Promise<boolean>;
  onOpenUrl?: (url: string) => void;
  addCatalogProps?: Omit<AddCatalogDialogProps, "open" | "onOpenChange" | "catalogId">;
  installProps?: Omit<InstallSkillDialogProps, "open" | "onOpenChange" | "items">;
  testID?: string;
};

const LABEL = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const BUTTON = "h-6 w-6 px-0 font-normal";
const ITEM_KEY = (item: SkillsCatalogItem) => `${item.sourceId}:${item.skillDir}`;
const canSelect = (item: SkillsCatalogItem) => item.installed?.isInstalled ? Boolean(item.installed.scope && item.installed.source) : item.installable;
const EMPTY: SkillsCatalogItem[] = [];

function relativeTime(isoDate: string) {
  const since = Date.parse(isoDate);
  if (!Number.isFinite(since)) return null;
  const minutes = Math.floor((Date.now() - since) / 60_000);
  if (minutes < 1) return t("common.relative.justNow");
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  const weeks = Math.floor(days / 7);
  const time = minutes < 60 ? t("common.relative.minutesAgoShort", { count: minutes }) : hours < 24 ? t("common.relative.hoursAgoShort", { count: hours })
    : days < 7 ? t("common.relative.daysAgoShort", { count: days }) : weeks < 52 ? t("common.relative.weeksAgoShort", { count: weeks }) : t("common.relative.yearsAgoShort", { count: Math.floor(days / 365) });
  return t("settings.skills.catalog.page.source.updated", { time });
}

function SourceCard(props: { source: SkillsCatalogSource; active: boolean; loading: boolean; count: number | null; onSelect: () => void; class?: string; testID?: string }) {
  return () => {
    const { source } = props;
    const stars = source.stars;
    const updated = source.repoUpdatedAt ? relativeTime(source.repoUpdatedAt) : null;
    return (
      <View testID={props.testID} role="button" accessibilityState={{ pressed: props.active }} onPress={props.onSelect}
        class={`min-h-24 max-[1025px]:pointer-coarse:min-h-9 min-w-0 flex-row items-start gap-3 rounded-[8px] p-3.5 text-start focus-visible:ring-2 focus-visible:ring-ring ${props.class ?? ""} ${props.active ? "bg-interactive-selection text-interactive-selection-foreground" : "bg-oc-tile hover:bg-interactive-hover"}`}>
        <View class="min-w-0 flex-1">
          <View class="flex-row items-center gap-2">
            <Text class={`truncate ${LABEL} font-medium text-foreground`}>{source.label}</Text>
            {props.loading ? <Icon name="refresh" class="size-3 shrink-0 animate-spin text-muted-foreground" /> : props.count === null ? null : <Text class={`${MICRO} shrink-0 text-muted-foreground`}>{t("settings.skills.catalog.page.source.skillsCount", { count: props.count })}</Text>}
          </View>
          <Text class={`mt-0.5 truncate font-mono ${MICRO} text-muted-foreground`}>{source.source}</Text>
          <View class={`mt-1 flex-row items-center gap-3 ${MICRO} text-muted-foreground`}>
            {stars != null ? <View class="flex-row items-center gap-1" tooltip={<TooltipContent><Text>{t("settings.skills.catalog.page.source.stars", { count: stars })}</Text></TooltipContent>}>
              <Icon name="star" class="size-3" /><Text>{new NumberFormat(currentIntlLocale(), { notation: "compact" }).format(stars)}</Text>
            </View> : null}
            {updated ? <Text>{updated}</Text> : null}
          </View>
        </View>
      </View>
    );
  };
}

function ConfirmDialog(props: { open: boolean; setOpen: (open: boolean) => void; title: string; description: string; action: string; busy: boolean; onConfirm: () => void; confirmTestID?: string }) {
  return (
    <Dialog open={props.open} onOpenChange={(next) => { if (!props.busy) props.setOpen(next); }}>
      <DialogContent class="max-w-[28rem]" accessibilityLabel={props.title} accessibilityDescription={props.description}>
        <DialogHeader><DialogTitle>{props.title}</DialogTitle><DialogDescription>{props.description}</DialogDescription></DialogHeader>
        <DialogFooter><Button size="sm" variant="ghost" disabled={props.busy} onPress={() => props.setOpen(false)} label={t("settings.common.actions.cancel")} />
          <Button testID={props.confirmTestID} size="sm" variant="destructive" disabled={props.busy} onPress={props.onConfirm} label={props.action} />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function IconAction(props: { testID?: string; label: string; icon: IconName; onPress: () => void; disabled?: boolean; busy?: boolean; large?: boolean; color?: string }) {
  return (
    <Tooltip content={props.label}><Button testID={props.testID} variant="ghost" size="xs" class={`${props.large ? "size-7 px-0 font-normal" : BUTTON} ${props.color ?? ""}`} onPress={props.onPress} disabled={props.disabled} accessibilityLabel={props.label}><Icon name={props.icon} class={props.busy ? "size-4 animate-spin" : "size-4"} /></Button></Tooltip>
  );
}

export function SkillsCatalogPage(props: SkillsCatalogPageProps) {
  const search = signal("");
  const addAnchor = settingsAnchor(() => "skills.catalog.add-catalog");
  const catalogDialog = signal<{ id: string | null } | null>(null);
  const installing = signal<SkillsCatalogItem[] | null>(null);
  const selection = signal<ReadonlySet<string>>(new Set());
  const uninstalling = signal<SkillsCatalogItem[]>([]);
  const deleting = signal(false);
  const removeOpen = signal(false);
  const removing = signal(false);
  let searchField: InputRef | undefined;
  const part = (id: string) => props.testID ? `${props.testID}-${id}` : undefined;
  const searching = () => search().trim().length > 0;
  const filtered = () => {
    const catalog = props.catalog;
    if (!catalog) return EMPTY;
    if (searching()) return rankByQuery(catalog.sources.flatMap(({ id }) => catalog.itemsBySource[id] ?? []), search(), (item) => [item.skillName, item.frontmatterName, item.description]);
    return catalog.selectedSourceId ? catalog.itemsBySource[catalog.selectedSourceId] ?? EMPTY : EMPTY;
  };
  const updateSelection = (items: SkillsCatalogItem[], checked: boolean) => {
    const next = new Set(untracked(selection));
    for (const item of items) { if (checked) next.add(ITEM_KEY(item)); else next.delete(ITEM_KEY(item)); }
    selection.set(next);
  };

  const loadCatalog = computed(() => props.catalog?.loadCatalog);
  const loadSource = computed(() => props.catalog?.loadSource);
  const catalogSources = computed(() => props.catalog?.sources);
  const loadedSources = computed(() => props.catalog?.loadedSourceIds);
  const selectedSource = computed(() => props.catalog?.selectedSourceId);
  effect(() => {
    const load = loadCatalog();
    if (load) untracked(() => void load());
  });
  effect(() => {
    const load = loadSource();
    const sources = catalogSources();
    const loaded = loadedSources();
    if (!load || !sources || !loaded) return;
    const pending = sources.filter(({ id }) => !loaded[id]);
    let active = true;
    untracked(() => void (async () => {
      for (const { id } of pending) {
        if (!active) return;
        await load(id);
      }
    })());
    return () => { active = false; };
  });
  effect(() => {
    const load = loadSource();
    const id = selectedSource();
    if (load && id && !loadedSources()?.[id]) untracked(() => void load(id));
  });
  effect(() => keymap.bind({ "mod+k": () => searchField?.focus(), "ctrl+k": () => searchField?.focus() }, { when: "always", overFocused: true }));
  effect(() => {
    const keys = new Set(filtered().filter((item) => item.installable || item.installed?.isInstalled).map(ITEM_KEY));
    const current = untracked(selection);
    const next = new Set([...current].filter((key) => keys.has(key)));
    if (next.size !== current.size) selection.set(next);
  });

  const external = (url: string) => props.onOpenUrl ? props.onOpenUrl(url) : void openUrl(url);
  const uninstall = async () => {
    const items = untracked(uninstalling);
    if (items.length === 0 || untracked(deleting)) return;
    deleting.set(true);
    const { hasCheckout, settingsDirectory = null } = props;
    const remaining: SkillsCatalogItem[] = [];
    const refresh = new Set<string>();
    try {
      for (const item of items) {
        const { scope, source, installationId } = item.installed ?? {};
        const ok = scope && source && (scope !== "project" || hasCheckout) && await props.deleteSkill?.(item.skillName, settingsDirectory, { scope, source, installationId });
        if (ok) { refresh.add(item.sourceId); updateSelection([item], false); } else remaining.push(item);
      }
      uninstalling.set(remaining);
      await Promise.all([...refresh].map((id) => props.catalog?.loadSource(id, { refresh: true })));
      if (remaining.length) toast.error(t("settings.skills.sidebar.toast.deleteSkillFailed"));
      else if (items.length === 1) toast.success(t("settings.skills.sidebar.toast.skillDeleted", { name: items[0].skillName }));
      else toast.success(t("settings.skills.catalog.page.toast.deleted", { count: items.length }));
    } finally { deleting.set(false); }
  };
  const removeCatalog = async () => {
    const id = props.catalog?.selectedSourceId;
    if (!id?.startsWith("custom:") || untracked(removing)) return;
    removing.set(true);
    try {
      if (!await props.saveRemovedCatalog?.(id, props.settingsDirectory ?? null) || !await props.catalog?.loadCatalog({ refresh: true })) throw new Error();
      removeOpen.set(false);
    } catch { toast.error(t("settings.skills.catalog.add.toast.saveFailed")); }
    finally { removing.set(false); }
  };
  const sources = () => props.catalog?.sources ?? [];
  const rows = computed(filtered);
  const src = () => props.catalog?.selectedSourceId ?? null;
  const custom = () => src()?.startsWith("custom:") ?? false;
  const busy = () => Boolean(props.catalog?.isLoadingCatalog || props.catalog?.isLoadingSource);
  const loading = () => {
    const catalog = props.catalog;
    const id = src();
    return (!searching() && id !== null && !catalog?.loadedSourceIds[id] && busy()) || (!!catalog?.isLoadingSource && rows().length === 0) || (!!catalog?.isLoadingCatalog && sources().length === 0);
  };
  const selected = computed(() => rows().filter((item) => selection().has(ITEM_KEY(item))));
  const batchId = computed(() => selected()[0]?.sourceId ?? (searching() ? rows().find((item) => item.installable || item.installed?.isInstalled)?.sourceId : src()));
  const selectable = computed(() => rows().filter((item) => item.sourceId === batchId() && canSelect(item)));
  const allSelected = () => selectable().length > 0 && selectable().every((item) => selection().has(ITEM_KEY(item)));
  const selectedInstall = () => selected().filter((item) => !item.installed?.isInstalled);
  const selectedDelete = () => selected().filter((item) => item.installed?.isInstalled && canSelect(item));
  const batchLabel = () => sources().find(({ id }) => id === batchId())?.label;
  const listLabel = () => searching() ? t("settings.skills.catalog.page.list.searchTitle") : sources().find(({ id }) => id === src())?.label ?? "";
  const selectLabel = () => t(allSelected() ? "settings.skills.catalog.page.actions.deselectAll" : "settings.skills.catalog.installFromRepo.actions.selectAll");
  const isLoaded = (id: string) => props.catalog?.loadedSourceIds[id] === true;
  const refresh = () => {
    const id = src();
    if (id && !searching()) void props.catalog?.loadSource(id, { refresh: true });
    else void props.catalog?.loadCatalog({ refresh: true });
  };
  const renderRow = (item: SkillsCatalogItem): JSX.Element => {
    const installed = item.installed?.isInstalled;
    const scope = item.installed?.scope;
    const url = skillCatalogUrl(item);
    const id = ITEM_KEY(item);
    const repo = <><Icon name="github" class="size-3 shrink-0" /><Text class="whitespace-nowrap font-mono">{item.repoSource}</Text></>;
    return (
      <View testID={part(`row-${id}`)} class="flex-row items-start justify-between gap-4 py-2">
        <View class="min-w-0 flex-1">
          <View class="flex-row items-center gap-2">
            <Checkbox testID={part(`select-${id}`)} checked={selection().has(id)} onChange={(checked) => updateSelection([item], checked)}
              disabled={!canSelect(item) || selected().length > 0 && batchId() !== item.sourceId} ariaLabel={`${t(installed ? "settings.skills.catalog.page.actions.delete" : "settings.skills.catalog.shared.actions.install")} ${item.skillName}`} />
            <Text class={`truncate ${LABEL} font-medium text-foreground`}>{item.skillName}</Text>
            {installed ? <Text class={`${MICRO} shrink-0 rounded bg-status-success/10 px-1.5 py-0.5 text-status-success`}>{t("settings.skills.catalog.page.badge.installed", { scope: scope || t("settings.skills.catalog.page.badge.unknown") })}</Text> : null}
            {!item.installable ? <Text class={`${MICRO} shrink-0 rounded bg-status-warning/10 px-1.5 py-0.5 text-status-warning`}>{t("settings.skills.catalog.page.badge.notInstallable")}</Text> : null}
          </View>
          <Text class={`mt-0.5 ${META} text-muted-foreground ${item.description ? "line-clamp-2" : "italic"}`}>{item.description || t("settings.skills.catalog.shared.noDescription")}</Text>
          <View class={`mt-1 min-w-0 flex-row items-center gap-2 ${MICRO} text-muted-foreground`}>
            {url ? <View role="link" onPress={() => external(url)} class="min-w-0 shrink flex-row items-center gap-1 overflow-hidden hover:underline" tooltip={<TooltipContent><Text>{t("settings.skills.catalog.page.skill.viewOnGithub")}</Text></TooltipContent>}>{repo}</View> : <Text class="min-w-0 shrink truncate font-mono">{item.repoSource}</Text>}
            {item.skillDir ? <><Text class="opacity-40">·</Text><Text class="min-w-0 shrink truncate">{item.skillDir}</Text></> : null}
          </View>
          {item.warnings?.length ? <Text class={`mt-1.5 self-start rounded bg-status-warning/10 px-2 py-1 ${MICRO} text-status-warning`}>{item.warnings.join(" · ")}</Text> : null}
        </View>
        <View class="shrink-0 flex-row items-center gap-1.5">
          {url ? <IconAction testID={part(`link-${id}`)} label={t("settings.skills.catalog.page.skill.viewOnGithub")} icon="external-link" onPress={() => external(url)} /> : null}
          {installed ? <IconAction testID={part(`delete-${id}`)} label={t("settings.skills.sidebar.deleteDialog.title")} icon="check" onPress={() => uninstalling.set([item])} disabled={!canSelect(item)} large color="text-status-success hover:text-status-error" />
            : <Button testID={part(`install-${id}`)} size="xs" variant="outline" class="font-normal" disabled={!item.installable} onPress={() => installing.set([item])} label={t("settings.skills.catalog.shared.actions.install")} />}
        </View>
      </View>
    );
  };

  return (
    <View testID={props.testID} class="h-full min-h-0 min-w-0 w-full">
      <SettingsPageLayout title={t("settings.skills.catalog.page.title")} showSaveStatus={false} namedBySidebar>
        <SettingsProjectSelector {...liveProps(() => props.projectSelector ?? {})} className="ms-auto mb-4 w-56 max-w-full" />
        <If when={props.showModeTabs !== false}><View class="mb-4 h-7"><SortableTabsStrip items={[{ id: "manual", label: t("settings.skills.catalog.page.mode.manual") }, { id: "external", label: t("settings.skills.catalog.page.mode.external") }]}
          activeId={props.mode} onSelect={(next) => { if (next === "manual" || next === "external") props.onModeChange(next); }} label={t("settings.skills.catalog.page.title")} closeLabel={(name) => name} layoutMode="fit" variant="animated" animateActivePill={false} class="h-full" /></View></If>
        <SettingsAnchorView settingsItem="skills.catalog.search" class="mb-5">
          <View testID={part("search-box")} class={`${FIELD_SURFACE} h-8 max-[1025px]:pointer-coarse:min-h-9 w-full max-w-[28rem] flex-row items-center gap-2 px-2.5`}>
            <FieldEdges radius={7} /><Icon name="search" class="size-3.5 text-muted-foreground" />
            <Input submitBehavior="submit" testID={part("search")} ref={(ref) => { searchField = ref; }} value={search()} placeholder={t("settings.skills.catalog.page.searchAllPlaceholder")}
              accessibilityLabel={t("settings.skills.catalog.page.searchAllPlaceholder")} onChange={({ value }) => search.set(value)} class="h-7 min-w-0 flex-1 text-[14px] max-[1025px]:pointer-coarse:text-[16px] placeholder:text-muted-foreground" />
            <If when={search()}><View testID={part("clear")} role="button" accessibilityLabel={t("settings.skills.catalog.page.search.clear")} onPress={() => { search.set(""); searchField?.focus(); }} class="size-4 items-center justify-center text-muted-foreground transition-colors hover:text-foreground"><Icon name="close" class="size-3" /></View></If>
          </View>
        </SettingsAnchorView>
        <View>
          <SettingsSection title={t("settings.skills.catalog.page.section.sources")} settingsItem="skills.catalog.source">
            <View class="grid grid-cols-1 gap-3 py-1.5 sm:grid-cols-2">
              <Each of={sources()} key={(source) => source.id}>{(source) => <SourceCard testID={part(`source-${source().id}`)} source={source()} active={source().id === src()} loading={!!props.catalog?.isLoadingSource && !isLoaded(source().id)}
                count={isLoaded(source().id) ? (props.catalog?.itemsBySource[source().id] ?? []).length : null} onSelect={() => props.catalog?.setSelectedSource(source().id)} />}</Each>
              <View ref={addAnchor.ref} testID={part("add")} role="button" onPress={() => catalogDialog.set({ id: null })} class={`min-h-24 max-[1025px]:pointer-coarse:min-h-9 flex-row items-start gap-3 rounded-[8px] border border-dashed border-foreground/14 p-3.5 text-start text-muted-foreground transition-colors hover:bg-interactive-hover ${addAnchor.highlightClass() ?? ""}`}>
                <View class="size-8 shrink-0 items-center justify-center"><Icon name="add" class="size-4" /></View>
                <View class="min-w-0"><Text class={LABEL}>{t("settings.skills.catalog.page.source.addOwnTitle")}</Text><Text class={`mt-0.5 ${MICRO}`}>{t("settings.skills.catalog.page.source.addOwnDescription")}</Text></View>
              </View>
            </View>
          </SettingsSection>
          <If when={props.catalog?.lastCatalogError}>{(error) => <SettingsSection><View class="rounded-[8px] bg-status-error-background px-4 py-3">
            <Text class={`${LABEL} font-medium text-status-error`}>{t("settings.skills.catalog.page.error.catalogTitle")}</Text><Text class={`mt-1 ${META} text-status-error/80`}>{error().message}</Text>
            <If when={error().kind === "authRequired" && custom()}><Button size="sm" variant="outline" class="mt-2 self-start" onPress={() => catalogDialog.set({ id: src() })} label={t("settings.skills.catalog.page.actions.editCatalog")} /></If>
          </View></SettingsSection>}</If>
          <SettingsSection>
            <View class="flex-row items-center justify-between gap-2 pb-2">
              <View class={`min-w-0 flex-row items-center gap-2 ${MICRO} text-muted-foreground`}><Text class="truncate font-medium uppercase tracking-wide">{listLabel()}</Text><Text class="shrink-0">{t("settings.skills.catalog.page.foundCount", { count: rows().length })}</Text></View>
              <View class="shrink-0 flex-row items-center gap-1">
                <IconAction testID={part("refresh")} label={t("settings.skills.catalog.page.actions.refreshTitle")} icon="refresh" onPress={refresh} disabled={busy()} busy={busy()} />
                <If when={custom() && !searching()}>
                  <IconAction testID={part("edit")} label={t("settings.skills.catalog.page.actions.editCatalog")} icon="edit" onPress={() => catalogDialog.set({ id: src() })} />
                  <IconAction testID={part("remove")} label={t("settings.skills.catalog.page.actions.removeCatalogTitle")} icon="delete-bin" onPress={() => removeOpen.set(true)} disabled={removing()} color="text-status-error hover:text-status-error" />
                </If>
              </View>
            </View>
            <If when={selectable().length > 0}><View class="min-h-8 flex-row flex-wrap content-center items-center justify-between gap-3 pb-2">
              <View class={`flex-row items-center gap-2 ${META} text-muted-foreground`}><Checkbox testID={part("select-all")} checked={allSelected()} indeterminate={selected().length > 0 && !allSelected()} onChange={(checked) => updateSelection(selectable(), checked)} ariaLabel={selectLabel()} />
                <Text>{selectLabel()}{searching() && batchLabel() ? ` · ${batchLabel()}` : ""}</Text></View>
              <If when={selected().length > 0}><View class="flex-row items-center gap-2"><Text class={`${META} text-muted-foreground`}>{t("settings.skills.catalog.installFromRepo.selectedCount", { selected: selected().length, total: selectable().length })}</Text>
                <If when={selectedInstall().length > 0}><Button testID={part("install-selected")} size="xs" onPress={() => installing.set(selectedInstall())} label={t("settings.skills.catalog.installFromRepo.actions.installSelected")} /></If>
                <If when={selectedDelete().length > 0}><Button testID={part("delete-selected")} size="xs" variant="destructive" onPress={() => uninstalling.set(selectedDelete())} label={t("settings.skills.catalog.page.actions.delete")} /></If></View></If>
            </View></If>
            <If when={loading()} else={
              <If when={rows().length > 0} else={<View class="items-center py-8 text-muted-foreground"><Text class={LABEL}>{t("settings.skills.catalog.page.empty.noSkillsTitle")}</Text><Text class={`mt-1 ${META} opacity-75`}>{t("settings.skills.catalog.page.empty.noSkillsDescription")}</Text></View>}>
                <SkillsCatalogRows items={rows()} itemKey={ITEM_KEY} renderRow={renderRow} />
              </If>
            }>
              <View class="items-center py-8 text-muted-foreground"><Icon name="refresh" class="mb-3 size-5 animate-spin opacity-50" /><Text class={META}>{t("settings.skills.catalog.page.loading.skills")}</Text></View>
            </If>
          </SettingsSection>
        </View>
      </SettingsPageLayout>
      <AddCatalogDialog {...liveProps(() => props.addCatalogProps ?? {})} open={catalogDialog() !== null} onOpenChange={(open: boolean) => { if (!open) catalogDialog.set(null); }} catalogId={catalogDialog()?.id ?? null} />
      <InstallSkillDialog {...liveProps(() => props.installProps ?? {})} open={installing() !== null} onOpenChange={(open: boolean) => { if (!open) installing.set(null); }} items={installing() ?? EMPTY} />
      <ConfirmDialog confirmTestID={part("confirm")} open={uninstalling().length > 0} setOpen={(open) => { if (!open) uninstalling.set([]); }} title={t("settings.skills.sidebar.deleteDialog.title")}
        description={uninstalling().length === 1 ? t("settings.skills.sidebar.deleteDialog.description", { name: uninstalling()[0].skillName }) : uninstalling().map((item) => item.skillName).join(", ")}
        action={t("settings.common.actions.delete")} busy={deleting()} onConfirm={() => void uninstall()} />
      <ConfirmDialog confirmTestID={part("confirm")} open={removeOpen()} setOpen={removeOpen.set} title={t("settings.skills.catalog.page.removeDialog.title")} description={t("settings.skills.catalog.page.removeDialog.description")}
        action={t("settings.skills.catalog.page.actions.removeCatalog")} busy={removing()} onConfirm={() => void removeCatalog()} />
    </View>
  );
}
