import { computed, effect, signal, Text, untracked, View, type JSX, type ScrollRef } from "nsh";

import { useGuestsStore } from "@/lib/guests/store";
import type { I18nKey } from "@/lib/i18n";
import {
  CATALOG_ENTRIES,
  catalogEntryHasAllInputs,
  catalogMcpComponent,
  catalogPluginPackageName,
  getCatalogEntry,
  type CatalogCategory,
  type CatalogComponent,
  type CatalogEntry,
  type CatalogPluginComponent,
  type CatalogSkillComponent,
} from "@/lib/integrations-catalog/registry";
import { rankByQuery } from "@/lib/search/fuzzySearch";
import { useUIStore } from "@/stores/useUIStore";

import { t, translate } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import {
  buildCatalogMcpDraft,
  EMPTY_MCP,
  EMPTY_PLUGINS,
  EMPTY_SKILLS,
  part,
  skillReportedName,
  STATUS_TEXT,
  type CardStatus,
  type ConfirmRequest,
} from "./integrations-catalog-model";
import type { IntegrationsCatalogViewProps } from "./integrations-catalog-view";
import { toast } from "./toast";

export function createIntegrationsCatalog(props: IntegrationsCatalogViewProps) {
  const selectedEntry = () => {
    const id = selectedId();
    return id ? getCatalogEntry(id) : undefined;
  };
  const open = () => useUIStore((state) => state.isIntegrationsCatalogOpen);
  const directory = () => props.directory ?? null;
  const mcp = () => (open() ? props.mcp ?? EMPTY_MCP : EMPTY_MCP);
  const plugins = () => (open() ? props.plugins ?? EMPTY_PLUGINS : EMPTY_PLUGINS);
  const skills = () => (open() ? props.skills ?? EMPTY_SKILLS : EMPTY_SKILLS);
  const guests = () => (open() ? useGuestsStore((state) => state.guests) : []);

  const selectedId = signal<string | null>(null);
  const pendingSignInId = signal<string | null>(null);
  const mcpSignInActive = signal(false);
  const query = signal("");
  const category = signal<CatalogCategory | null>(null);
  const busyId = signal<string | null>(null);
  const confirm = signal<ConfirmRequest | null>(null);
  const inputValues = signal<Record<string, Record<string, string>>>({});
  const tokenValues = signal<Record<string, string>>({});
  let scroller: ScrollRef | undefined;
  let browseScrollTop = 0;

  const showEntry = (id: string | null) => {
    selectedId.set(id);
    pendingSignInId.set(null);
  };

  effect(() => {
    const id = selectedId();
    untracked(() => scroller?.scrollTo({ y: id ? 0 : browseScrollTop, animated: false }));
  });

  effect(() => {
    if (!open()) return;
    const dir = directory();
    untracked(() => {
      props.mcp?.load?.();
      props.plugins?.load?.();
      props.skills?.load?.();
      props.extensions?.loadCatalog?.();
      void props.mcp?.refresh?.({ directory: dir });
    });
  });

  effect(() => {
    if (open()) return;
    selectedId.set(null);
    pendingSignInId.set(null);
    browseScrollTop = 0;
    query.set("");
    category.set(null);
    busyId.set(null);
    confirm.set(null);
    inputValues.set({});
    tokenValues.set({});
  });

  const readInput = (entry: CatalogEntry, inputId: string): string => {
    const input = entry.inputs?.find((candidate) => candidate.id === inputId);
    return inputValues()[entry.id]?.[inputId] ?? input?.defaultValue ?? "";
  };
  const setInputValue = (entryId: string, inputId: string, value: string) =>
    inputValues.set({ ...inputValues(), [entryId]: { ...inputValues()[entryId], [inputId]: value } });
  const readToken = (entry: CatalogEntry): string => tokenValues()[entry.id] ?? "";
  const setTokenValue = (entryId: string, value: string) => tokenValues.set({ ...tokenValues(), [entryId]: value });
  const inputsOf = (entry: CatalogEntry) => Object.fromEntries((entry.inputs ?? []).map((input) => [input.id, readInput(entry, input.id)]));

  const installedMcp = computed(() => new Set(mcp().servers.map((server) => server.name)));
  const installedPluginNames = computed(() => new Set(plugins().entries.filter((entry) => entry.parsedKind === "npm").map((entry) => catalogPluginPackageName(entry.spec))));
  const catalogSkillKeys = computed(() =>
    new Set(
      skills()
        .installed.filter((skill) => skill.scope === "user" && skill.source === "opencode")
        .map((skill) => `${skill.path.split(/[\\/]/).at(-2) ?? ""}\u0000${skill.name}`),
    ));
  const installedGuestIds = computed(() => new Set(guests().map((guest) => guest.id)));

  const isMcpInstalled = (entry: CatalogEntry) => installedMcp().has(entry.id);
  const isPluginInstalled = (component: CatalogPluginComponent) => installedPluginNames().has(catalogPluginPackageName(component.spec));
  const isSkillInstalled = (component: CatalogSkillComponent) => catalogSkillKeys().has(`${component.skillDir}\u0000${skillReportedName(component)}`);
  const isExtensionInstalled = (guestId: string) => installedGuestIds().has(guestId);
  const isComponentInstalled = (entry: CatalogEntry, component: CatalogComponent): boolean => {
    if (component.kind === "mcp") return isMcpInstalled(entry);
    if (component.kind === "plugin") return isPluginInstalled(component);
    if (component.kind === "extension") return isExtensionInstalled(component.guestId);
    return isSkillInstalled(component);
  };
  const isEntryInstalled = (entry: CatalogEntry) => isComponentInstalled(entry, catalogMcpComponent(entry) ?? entry.components[0]);
  const installedEntries = computed(() => CATALOG_ENTRIES.filter((entry) => entry.components.some((component) => isComponentInstalled(entry, component))));

  const searchResults = computed(() => {
    const normalized = query().trim().toLowerCase();
    if (!normalized) return null;
    return rankByQuery([...CATALOG_ENTRIES], normalized, (entry) => [entry.name, entry.publisher, translate(entry.descriptionKey)]);
  });

  const componentKindLabelKey = (component: CatalogComponent): I18nKey => {
    if (component.kind === "plugin") return "integrationsCatalog.status.plugin";
    if (component.kind === "skill") return "integrationsCatalog.status.skill";
    if (component.kind === "extension") return "integrationsCatalog.status.extension";
    if (component.local) return "integrationsCatalog.status.local";
    if (component.auth === "token") return "integrationsCatalog.status.token";
    if (component.auth === "none") return "integrationsCatalog.status.noAuth";
    return "integrationsCatalog.status.oauth";
  };

  const runtimeOf = (entry: CatalogEntry) => mcp().statuses[entry.id]?.status.status;

  const statusOf = (entry: CatalogEntry): CardStatus => {
    const runtime = runtimeOf(entry);
    if (runtime === "needs_auth") return { label: t("integrationsCatalog.status.needsAuth"), tone: "warning" };
    if (runtime === "failed") return { label: t("integrationsCatalog.status.failed"), tone: "warning" };
    if (isEntryInstalled(entry)) {
      const plugin = entry.components.find((component): component is CatalogPluginComponent => component.kind === "plugin");
      const release = plugin ? plugins().registryInfo[plugin.spec] : undefined;
      if (release?.kind === "npm-ok" && release.hasUpdate) return { label: t("integrationsCatalog.status.updateAvailable"), tone: "warning" };
      if (mcp().servers.find((candidate) => candidate.name === entry.id)?.disabled) return { label: t("integrationsCatalog.status.disabled"), tone: "neutral" };
      return { label: t("integrationsCatalog.status.installed"), tone: "success" };
    }
    return { label: translate(componentKindLabelKey(entry.components[0])), tone: "neutral" };
  };

  const openSettings = (page: "mcp" | "plugins" | "skills.catalog" | "extensions") => {
    const ui = useUIStore.getState();
    ui.setSettingsPage(page);
  };

  const selectPluginFor = (spec: string) => {
    const installed = plugins().entries.find((candidate) => catalogPluginPackageName(candidate.spec) === catalogPluginPackageName(spec));
    props.plugins?.select?.(installed?.id ?? null);
  };

  const openInSettings = (entry: CatalogEntry) => {
    const component = catalogMcpComponent(entry);
    const plugin = entry.components.find((candidate): candidate is CatalogPluginComponent => candidate.kind === "plugin");
    if (component) {
      openSettings("mcp");
      props.mcp?.select?.(entry.id);
    } else if (plugin) {
      openSettings("plugins");
      selectPluginFor(plugin.spec);
    } else {
      openSettings("skills.catalog");
    }
    useUIStore.getState().setSettingsDialogOpen(true);
  };

  const configureComponent = (entry: CatalogEntry, component: CatalogComponent) => {
    if (component.kind === "skill") {
      props.openSkillSettings?.(skillReportedName(component), directory());
      return;
    }
    if (component.kind === "mcp") {
      openSettings("mcp");
      props.mcp?.select?.(entry.id);
    } else if (component.kind === "plugin") {
      openSettings("plugins");
      selectPluginFor(component.spec);
    } else {
      openSettings("extensions");
    }
    useUIStore.getState().setSettingsDialogOpen(true);
  };

  const installEntry = async (entry: CatalogEntry, only?: CatalogComponent) => {
    const targetDirectory = directory();
    busyId.set(entry.id);
    try {
      let failed = false;
      let errorDetail: string | null = null;
      const pendingSkills = new Map<string, CatalogSkillComponent[]>();
      for (const component of only ? [only] : entry.components) {
        if (component.kind === "mcp") {
          if (isMcpInstalled(entry)) continue;
          const tokenValue = component.auth === "token" ? readToken(entry) : "";
          const result = (await props.mcp?.create?.(buildCatalogMcpDraft(entry, component, inputsOf(entry), tokenValue))) ?? { ok: false };
          if (!result.ok) {
            failed = true;
            continue;
          }
          if (result.reloadFailed) {
            toast.warning(result.message || t("integrationsCatalog.install.success", { name: entry.name }), { description: result.warning || undefined });
          }
          if (component.auth === "oauth") {
            selectedId.set(entry.id);
            pendingSignInId.set(entry.id);
          }
          await props.mcp?.refresh?.({ directory: targetDirectory, silent: true }).catch(() => undefined);
        } else if (component.kind === "plugin") {
          if (isPluginInstalled(component)) continue;
          const result = (await props.plugins?.create?.({ spec: component.spec, scope: "user" })) ?? { ok: false };
          if (!result.ok) failed = true;
        } else if (component.kind === "extension") {
          if (isExtensionInstalled(component.guestId)) continue;
          const result = (await props.extensions?.install?.(component.gitUrl)) ?? { ok: false };
          if (!result.ok) {
            failed = true;
            errorDetail = errorDetail ?? result.code ?? null;
          }
        } else {
          if (isSkillInstalled(component)) continue;
          const batch = pendingSkills.get(component.source) ?? [];
          batch.push(component);
          pendingSkills.set(component.source, batch);
        }
      }
      for (const [source, batch] of pendingSkills) {
        const response = await props.skills?.install?.({
          source,
          scope: "user",
          selections: batch.map((component) => ({ skillDir: component.subpath })),
          conflictPolicy: "skipAll",
        });
        if (!response?.ok) {
          failed = true;
          errorDetail = response?.error?.message ?? errorDetail;
        }
      }
      if (failed) toast.error(t("integrationsCatalog.install.failed", { name: entry.name }), { description: errorDetail ?? undefined });
      else toast.success(t("integrationsCatalog.install.success", { name: entry.name }));
    } finally {
      busyId.set(null);
    }
  };

  const uninstallEntry = async (entry: CatalogEntry) => {
    const targetDirectory = directory();
    busyId.set(entry.id);
    confirm.set(null);
    try {
      let failed = false;
      let errorDetail: string | null = null;
      if (catalogMcpComponent(entry) && isMcpInstalled(entry)) {
        const result = (await props.mcp?.remove?.(entry.id)) ?? { ok: false };
        if (!result.ok) {
          failed = true;
          errorDetail = t("integrationsCatalog.uninstall.mcpDetail");
        }
      }
      for (const component of entry.components) {
        if (component.kind === "plugin" && isPluginInstalled(component)) {
          const installed = plugins().entries.find((candidate) => catalogPluginPackageName(candidate.spec) === catalogPluginPackageName(component.spec));
          if (installed) {
            const result = (await props.plugins?.remove?.(installed.id)) ?? { ok: false };
            if (!result.ok) {
              failed = true;
              errorDetail = t("integrationsCatalog.uninstall.pluginDetail", { spec: component.spec });
            }
          }
        }
        if (component.kind === "extension" && isExtensionInstalled(component.guestId)) {
          const result = (await props.extensions?.uninstall?.(component.guestId)) ?? { ok: false };
          if (!result.ok) {
            failed = true;
            errorDetail = t("integrationsCatalog.uninstall.extensionDetail", { name: component.guestId });
          }
        }
        if (component.kind === "skill" && isSkillInstalled(component)) {
          const ok = await props.skills?.remove?.(component.skillDir, targetDirectory, { scope: "user", source: "opencode" });
          if (!ok) {
            failed = true;
            errorDetail = t("integrationsCatalog.uninstall.skillDetail", { name: component.skillDir });
          }
        }
      }
      if (failed) toast.error(t("integrationsCatalog.uninstall.failed", { name: entry.name }), { description: errorDetail ?? undefined });
      else toast.success(t("integrationsCatalog.uninstall.success", { name: entry.name }));
    } finally {
      busyId.set(null);
    }
  };

  const canInstallEntry = (entry: CatalogEntry): boolean => {
    const component = catalogMcpComponent(entry);
    if (!component) return true;
    if (component.auth === "token") return readToken(entry).trim() !== "" || component.remote?.tokenOptional === true;
    return catalogEntryHasAllInputs(entry, inputsOf(entry));
  };

  const requestInstall = (entry: CatalogEntry) => {
    if (!canInstallEntry(entry)) {
      showEntry(entry.id);
      return;
    }
    if (entry.components.some((component) => component.kind === "plugin")) {
      confirm.set({ kind: "plugin-install", entry });
      return;
    }
    void installEntry(entry);
  };

  const rowAction = (entry: CatalogEntry, rowID: string | undefined): JSX.Element => {
    if (busyId() === entry.id) {
      return (
        <View testID={part(rowID, "busy")} accessibilityLabel={t("integrationsCatalog.action.installing")} class="size-8 shrink-0 items-center justify-center">
          <Icon name="loader-4" class="size-4 animate-spin text-muted-foreground" />
        </View>
      );
    }
    const status = statusOf(entry);
    if (status.tone === "warning") return <Text testID={part(rowID, "status")} class={cx("shrink-0 text-[12px] leading-[17px]", STATUS_TEXT.warning)}>{status.label}</Text>;
    if (!isEntryInstalled(entry)) {
      return (
        <Button
          testID={part(rowID, "install")}
          variant="ghost"
          size="icon"
          class="shrink-0 rounded-full text-muted-foreground hover:text-foreground"
          accessibilityLabel={t("integrationsCatalog.action.installNamed", { name: entry.name })}
          onPress={() => requestInstall(entry)}
        >
          <Icon name="add" class="size-5" />
        </Button>
      );
    }
    if (status.tone === "success") {
      return (
        <View testID={part(rowID, "installed")} role="image" accessibilityLabel={status.label} tooltip={<Text>{status.label}</Text>} class="size-8 shrink-0 items-center justify-center">
          <Icon name="check" class="size-4 text-status-success" />
        </View>
      );
    }
    return <Text testID={part(rowID, "status")} class="shrink-0 text-[12px] leading-[17px] text-muted-foreground">{status.label}</Text>;
  };

  return {
    showEntry, rowAction, searchResults, query, category, installedEntries, selectedEntry, selectedId, statusOf, readInput,
    setInputValue, readToken, setTokenValue, runtimeOf, mcp, mcpSignInActive, directory, pendingSignInId, isComponentInstalled,
    inputsOf, configureComponent, isEntryInstalled, busyId, confirm, installEntry, canInstallEntry, requestInstall, openInSettings,
    isMcpInstalled, componentKindLabelKey, uninstallEntry, open,
    get scroller() { return scroller; },
    set scroller(value: typeof scroller) { scroller = value; },
    get browseScrollTop() { return browseScrollTop; },
    set browseScrollTop(value: typeof browseScrollTop) { browseScrollTop = value; },
  };
}

export type IntegrationsCatalog = ReturnType<typeof createIntegrationsCatalog>;
