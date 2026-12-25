import { Canvas, computed, effect, Image, openUrl, Path2D, signal, Text, untracked, View } from "nsh";
import type { ImageAsset, JSX, ScrollRef } from "nsh";
import { Input as NativeInput } from "nsh/base";
import { MCP_DRAFT_OAUTH_UNSET } from "@/components/sections/mcp/mcpDraft";
import type { I18nKey } from "@/lib/i18n";
import { brandIconFor } from "@/lib/integrations-catalog/brand-icons";
import {
  CATALOG_CATEGORY_ORDER,
  CATALOG_ENTRIES,
  CATALOG_FEATURED_IDS,
  catalogComponentName,
  catalogEntryHasAllInputs,
  catalogMcpComponent,
  catalogPluginPackageName,
  getCatalogEntry,
  interpolateCatalogTokens,
} from "@/lib/integrations-catalog/registry";
import type {
  CatalogCategory,
  CatalogComponent,
  CatalogEntry,
  CatalogMcpComponent,
  CatalogPluginComponent,
  CatalogSkillComponent,
} from "@/lib/integrations-catalog/registry";
import { useGuestsStore } from "@/lib/guests/store";
import type { McpServerStatus } from "@/lib/opencode/model";
import { rankByQuery } from "@/lib/search/fuzzySearch";
import type { McpDraft } from "@/stores/useMcpConfigStore";
import type { RegistryResult } from "@/stores/usePluginsStore";
import type { SkillsInstallRequest, SkillsInstallResponse } from "@/lib/api/skills-catalog";
import { useUIStore } from "@/stores/useUIStore";

import { Button } from "./button";
import { cx } from "./class-names";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { icons } from "./icons";
import type { IconName } from "./icons";
import { FieldEdges, FIELD_SURFACE, Input } from "./input/input";
import { McpOAuthSignIn } from "./mcp-o-auth-sign-in";
import { ScrollableOverlay } from "./scrollable-overlay";
import { toast } from "./toast";
import { t, translate } from "../lib/i18n";
import { formatNumberToLocaleString } from "../lib/i18n/intl";

type StatusTone = "success" | "warning" | "neutral";
type CardStatus = { label: string; tone: StatusTone };
type MutationResult = { ok: boolean; reloadFailed?: boolean; message?: string; warning?: string };

export type CatalogMcpApi = {
  servers: readonly { name: string; disabled?: boolean }[];
  statuses: Readonly<Partial<Record<string, McpServerStatus>>>;
  load?: () => void;
  create?: (draft: McpDraft) => Promise<MutationResult>;
  remove?: (name: string) => Promise<MutationResult>;
  select?: (name: string) => void;
  refresh?: (options: { directory: string | null; silent?: boolean }) => Promise<void>;
  connect?: (name: string, directory: string | null) => void;
};

export type CatalogPluginApi = {
  entries: readonly { id: string; spec: string; parsedKind?: string }[];
  registryInfo: Readonly<Partial<Record<string, RegistryResult>>>;
  load?: () => void;
  create?: (input: { spec: string; scope: "user" }) => Promise<MutationResult>;
  remove?: (id: string) => Promise<MutationResult>;
  select?: (id: string | null) => void;
};

export type CatalogSkillApi = {
  installed: readonly { name: string; path: string; scope: string; source: string }[];
  load?: () => void;
  remove?: (skillDir: string, directory: string | null, location: { scope: "user"; source: "opencode" }) => Promise<boolean>;
  install?: (request: SkillsInstallRequest) => Promise<SkillsInstallResponse>;
};

export type CatalogExtensionApi = {
  loadCatalog?: () => void;
  install?: (gitUrl: string) => Promise<{ ok: boolean; code?: string }>;
  uninstall?: (guestId: string) => Promise<{ ok: boolean }>;
};

export type IntegrationsCatalogViewProps = {
  directory?: string | null;
  mcp?: CatalogMcpApi;
  plugins?: CatalogPluginApi;
  skills?: CatalogSkillApi;
  extensions?: CatalogExtensionApi;
  openSkillSettings?: (skillName: string, directory: string | null) => void;
  vendorLogo?: (entryId: string) => ImageAsset | string | undefined;
  testID?: string;
};

type ConfirmRequest = { kind: "plugin-install"; entry: CatalogEntry; component?: CatalogComponent } | { kind: "uninstall"; entry: CatalogEntry };

const EMPTY_MCP: CatalogMcpApi = { servers: [], statuses: {} };
const EMPTY_PLUGINS: CatalogPluginApi = { entries: [], registryInfo: {} };
const EMPTY_SKILLS: CatalogSkillApi = { installed: [] };

const REQUIRES_KEY = {
  node: "integrationsCatalog.requires.node",
  python: "integrationsCatalog.requires.python",
  docker: "integrationsCatalog.requires.docker",
} satisfies Record<"node" | "python" | "docker", I18nKey>;

const CATEGORY_LABEL_KEY = {
  product: "integrationsCatalog.category.product",
  openchamber: "integrationsCatalog.category.openchamber",
  code: "integrationsCatalog.category.code",
  design: "integrationsCatalog.category.design",
  cloud: "integrationsCatalog.category.cloud",
  data: "integrationsCatalog.category.data",
  quality: "integrationsCatalog.category.quality",
  ai: "integrationsCatalog.category.ai",
  other: "integrationsCatalog.category.other",
} satisfies Record<CatalogCategory, I18nKey>;

const COMPONENT_ICON = {
  mcp: "server",
  plugin: "puzzle",
  skill: "box-3",
  extension: "apps",
} satisfies Record<CatalogComponent["kind"], IconName>;

const TILE_SIZE = {
  sm: { tile: "size-5 rounded-[5px]", glyph: 12, icon: "size-3" },
  md: { tile: "size-10 rounded-[10px]", glyph: 22, icon: "size-[22px]" },
  lg: { tile: "size-16 rounded-2xl", glyph: 36, icon: "size-9" },
} as const;

const STATUS_TEXT = { success: "text-status-success", warning: "text-status-warning", neutral: "text-muted-foreground" } satisfies Record<StatusTone, string>;

const catalogComponentKey = (component: CatalogComponent): string => {
  if (component.kind === "skill") return `skill:${component.subpath}`;
  if (component.kind === "plugin") return `plugin:${component.spec}`;
  if (component.kind === "extension") return `extension:${component.guestId}`;
  return "mcp";
};

const catalogComponentHref = (component: CatalogComponent): string | null => {
  if (component.kind === "skill") return `https://github.com/${component.source}/tree/HEAD/${component.subpath}`;
  if (component.kind === "plugin") return `https://www.npmjs.com/package/${catalogPluginPackageName(component.spec)}`;
  if (component.kind === "extension") return component.gitUrl;
  return null;
};

const skillReportedName = (component: CatalogSkillComponent): string => component.skillName ?? component.skillDir;

const isIconName = (name: string): name is IconName => Object.hasOwn(icons, name);

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

const buildCatalogMcpDraft = (entry: CatalogEntry, component: CatalogMcpComponent, values: Record<string, string>, tokenValue: string): McpDraft => {
  const base: McpDraft = {
    name: entry.id,
    scope: "user",
    type: "local",
    command: [],
    url: "",
    environment: [],
    headers: [],
    ...MCP_DRAFT_OAUTH_UNSET,
    oauthAuthServerMetadataUrl: "",
    protocol: "auto",
    timeoutStartup: "",
    timeoutCatalog: "",
    timeoutExecution: "",
    codemode: "default",
    disabled: false,
  };
  if (component.remote) {
    const header = component.remote.tokenHeader;
    const trimmed = tokenValue.trim();
    return {
      ...base,
      type: "remote",
      url: interpolateCatalogTokens(component.remote.url, values),
      headers: header && (trimmed !== "" || !component.remote.tokenOptional) ? [{ key: header.name, value: `${header.valuePrefix ?? ""}${trimmed}` }] : [],
    };
  }
  const local = component.local;
  return {
    ...base,
    type: "local",
    command: local ? local.command.map((piece) => interpolateCatalogTokens(piece, values)) : [],
    timeoutStartup: local?.timeoutMs ? String(local.timeoutMs) : "",
  };
};

function BrandTile(props: { entry: CatalogEntry; size: keyof typeof TILE_SIZE; vendorLogo?: IntegrationsCatalogViewProps["vendorLogo"] }) {
  return () => {
    const brand = brandIconFor(props.entry.id);
    const logo = brand ? undefined : props.vendorLogo?.(props.entry.id);
    const size = TILE_SIZE[props.size];
    if (logo) {
      return (
        <Image src={logo} accessibilityElementsHidden class={cx(size.tile, "shrink-0 overflow-hidden object-cover ring-1 ring-interactive-border")} />
      );
    }
    const iconName = props.entry.icon;
    return (
      <View
        class={cx(
          size.tile,
          "shrink-0 items-center justify-center",
          brand
            ? "inset-ring-1 inset-ring-interactive-border"
            : "bg-surface-muted text-muted-foreground ring-1 ring-interactive-border",
        )}
        style={brand ? { backgroundColor: brand.color } : undefined}
      >
        {brand ? (
          <Canvas
            accessibilityElementsHidden
            style={{ width: size.glyph, height: size.glyph }}
            draw={(cx2, box) => {
              cx2.scale(box.width / 24, box.height / 24);
              cx2.fillStyle = brand.glyph;
              cx2.fill(new Path2D(brand.path));
            }}
          />
        ) : isIconName(iconName) ? (
          <Icon name={iconName} class={size.icon} />
        ) : null}
      </View>
    );
  };
}

function SectionHeading(props: { title: string; count?: number; testID?: string }) {
  return (
    <View testID={props.testID} role="header" class="flex-row items-baseline gap-2 border-b border-interactive-border pb-2.5">
      <Text class="text-[16px] leading-[24px] font-semibold text-foreground">{props.title}</Text>
      {props.count !== undefined ? <Text class="text-[14px] leading-[20px] text-muted-foreground">{formatNumberToLocaleString(props.count, "en-US", { useGrouping: false })}</Text> : null}
    </View>
  );
}

function LinkText(props: { href: string; label: string; class?: string; testID?: string; mono?: boolean }) {
  return (
    <View testID={props.testID} role="link" onPress={() => void openUrl(props.href)} class={cx("max-w-full flex-row items-center gap-1 text-foreground transition-colors hover:text-primary-text", props.class)}>
      <Text class={cx("truncate", props.mono && "font-mono text-[12px]")} style={{ direction: "ltr" }}>
        {props.label}
      </Text>
      <Icon name="external-link" class="size-3.5 shrink-0 text-muted-foreground" />
    </View>
  );
}

export function IntegrationsCatalogView(props: IntegrationsCatalogViewProps) {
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

  const row = (entry: CatalogEntry, group: string) => {
    const rowID = part(props.testID, `${group}-row-${entry.id}`);
    return (
      <View
        testID={rowID}
        role="button"
        onPress={() => showEntry(entry.id)}
        class="group min-w-0 flex-row items-center gap-3 rounded-xl py-2.5 focus-visible:ring-2 focus-visible:ring-interactive-focus-ring"
      >
        <BrandTile entry={entry} size="md" vendorLogo={props.vendorLogo} />
        <View class="min-w-0 flex-1">
          <View class="min-w-0 flex-row items-center gap-1.5">
            <Text class="truncate text-[14px] leading-[20px] font-medium text-foreground">{entry.name}</Text>
            {entry.status === "beta" ? (
              <Text class="shrink-0 rounded-full bg-surface-muted px-1.5 text-[12px] leading-[17px] text-muted-foreground">{t("integrationsCatalog.status.beta")}</Text>
            ) : null}
          </View>
          <Text class="truncate text-[14px] leading-[20px] text-muted-foreground transition-colors group-hover:text-foreground/80">{translate(entry.descriptionKey)}</Text>
        </View>
        {rowAction(entry, rowID)}
      </View>
    );
  };

  const rows = (entries: readonly CatalogEntry[], group: string) => (
    <View class="mt-2 grid gap-x-10" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))" }}>
      {entries.map((entry) => row(entry, group))}
    </View>
  );

  const entriesIn = (target: CatalogCategory) => CATALOG_ENTRIES.filter((entry) => entry.categories.includes(target));

  const browseSections = () => {
    const results = searchResults();
    if (results) {
      return results.length === 0 ? (
        <Text testID={part(props.testID, "no-matches")} class="py-16 text-center text-[14px] leading-[20px] text-muted-foreground">
          {t("integrationsCatalog.empty.noMatches", { query: query().trim() })}
        </Text>
      ) : (
        <View>
          <SectionHeading title={t("integrationsCatalog.section.results")} count={results.length} />
          {rows(results, "results")}
        </View>
      );
    }
    const chosen = category();
    if (chosen) {
      const entries = entriesIn(chosen);
      return (
        <View>
          <SectionHeading title={translate(CATEGORY_LABEL_KEY[chosen])} count={entries.length} />
          {rows(entries, chosen)}
        </View>
      );
    }
    const featured = CATALOG_FEATURED_IDS.flatMap((id) => {
      const entry = getCatalogEntry(id);
      return entry ? [entry] : [];
    });
    return (
      <View class="flex-col gap-10">
        <View>
          <SectionHeading title={t("integrationsCatalog.section.featured")} />
          {rows(featured, "featured")}
        </View>
        {CATALOG_CATEGORY_ORDER.map((target) => {
          const entries = entriesIn(target);
          if (entries.length === 0) return null;
          return (
            <View>
              <View role="header" class="flex-row border-b border-interactive-border pb-2.5">
                <View
                  testID={part(props.testID, `heading-${target}`)}
                  role="button"
                  onPress={() => category.set(target)}
                  class="group flex-row items-center gap-1 rounded-sm focus-visible:ring-2 focus-visible:ring-interactive-focus-ring"
                >
                  <Text class="text-[16px] leading-[24px] font-semibold text-foreground">{translate(CATEGORY_LABEL_KEY[target])}</Text>
                  <Text class="ms-1 text-[14px] leading-[20px] text-muted-foreground">{formatNumberToLocaleString(entries.length, "en-US", { useGrouping: false })}</Text>
                  <Icon name="arrow-right-s" class="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" />
                </View>
              </View>
              {rows(entries, target)}
            </View>
          );
        })}
      </View>
    );
  };

  const browse = () => (
    <View testID={part(props.testID, "browse")} class="w-full max-w-[920px] self-center px-8 pb-12">
      <View class="flex-row flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <Text role="header" class="min-w-0 text-[24px] leading-[32px] font-semibold text-foreground">{t("integrationsCatalog.page.title")}</Text>
        <View class="relative w-full max-w-xs flex-row items-center">
          <Input
            testID={part(props.testID, "search")}
            value={query()}
            onChange={(next) => query.set(next)}
            placeholder={t("integrationsCatalog.search.placeholder")}
            label={t("integrationsCatalog.search.placeholder")}
            inputClass="ps-[22px]"
          />
          <View accessibilityElementsHidden class="pointer-events-none absolute start-2.5 top-0 bottom-0 justify-center">
            <Icon name="search" class="size-3.5 text-muted-foreground" />
          </View>
        </View>
      </View>
      {searchResults() ? null : (
        <View role="group" accessibilityLabel={t("integrationsCatalog.info.category")} class="mt-4 flex-row flex-wrap gap-1.5">
          <Button testID={part(props.testID, "category-all")} variant="chip" size="sm" class="rounded-full" pressed={category() === null} onPress={() => category.set(null)} label={t("integrationsCatalog.category.all")} />
          {CATALOG_CATEGORY_ORDER.map((target) => (
            <Button
              testID={part(props.testID, `category-${target}`)}
              variant="chip"
              size="sm"
              class="rounded-full"
              pressed={category() === target}
              onPress={() => category.set(category() === target ? null : target)}
              label={translate(CATEGORY_LABEL_KEY[target])}
            />
          ))}
        </View>
      )}
      <View class="mt-8">{browseSections()}</View>
    </View>
  );

  const rail = () => {
    const installed = installedEntries();
    return (
      <View testID={part(props.testID, "rail")} class="w-56 shrink-0 flex-col border-e border-edge">
        <ScrollableOverlay outerClass="flex-1 min-h-0" contentClass="p-2" disableHorizontal>
          <View
            testID={part(props.testID, "rail-discover")}
            role="button"
            accessibilityState={{ pressed: !selectedEntry() }}
            onPress={() => showEntry(null)}
            class={cx(
              "w-full flex-row items-center gap-2 rounded-md px-2 py-1.5 transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              !selectedEntry() ? "bg-interactive-selection text-interactive-selection-foreground" : "text-muted-foreground transition-colors hover:text-foreground",
            )}
          >
            <Icon name="compass-3" class="size-4 shrink-0" />
            <Text class="min-w-0 flex-1 truncate text-[13.5px] leading-[20px]">{t("integrationsCatalog.rail.discover")}</Text>
          </View>
          <View class="mt-5 flex-row items-baseline gap-1.5 px-2 pb-1.5">
            <Text class="text-[12px] leading-[17px] font-medium text-muted-foreground">{t("integrationsCatalog.filter.installed")}</Text>
            <Text class="text-[12px] leading-[17px] text-muted-foreground">{formatNumberToLocaleString(installed.length, "en-US", { useGrouping: false })}</Text>
          </View>
          {installed.length === 0 ? (
            <Text testID={part(props.testID, "rail-empty")} class="px-2 text-[12px] leading-[17px] text-muted-foreground">{t("integrationsCatalog.rail.installedEmpty")}</Text>
          ) : (
            installed.map((entry) => {
              const selected = selectedId() === entry.id;
              const status = statusOf(entry);
              return (
                <View
                  testID={part(props.testID, `rail-${entry.id}`)}
                  role="button"
                  accessibilityState={{ pressed: selected }}
                  onPress={() => showEntry(entry.id)}
                  class={cx(
                    "w-full flex-row items-center gap-2 rounded-md px-2 py-1.5 transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                    selected ? "bg-interactive-selection text-interactive-selection-foreground" : "text-foreground/80 transition-colors hover:text-foreground",
                  )}
                >
                  <BrandTile entry={entry} size="sm" vendorLogo={props.vendorLogo} />
                  <Text class="min-w-0 flex-1 truncate text-[13.5px] leading-[20px]">{entry.name}</Text>
                  {status.tone === "warning" ? <View role="image" accessibilityLabel={status.label} tooltip={<Text>{status.label}</Text>} class="size-1.5 shrink-0 rounded-full bg-status-warning" /> : null}
                </View>
              );
            })
          )}
        </ScrollableOverlay>
      </View>
    );
  };

  const field = (label: string, control: JSX.Element, extra?: JSX.Element) => (
    <View class="flex-row flex-wrap items-center gap-x-4 gap-y-1.5">
      <Text class="w-36 shrink-0 text-[14px] leading-[20px] text-muted-foreground">{label}</Text>
      <View class="w-full max-w-xs">{control}</View>
      {extra}
    </View>
  );

  const setup = (entry: CatalogEntry, component: CatalogMcpComponent) => {
    const needsToken = component.auth === "token" && Boolean(component.remote);
    const notes = [
      ...(component.local
        ? [...(component.local.requires ?? []).map((requirement) => t(REQUIRES_KEY[requirement])), t("integrationsCatalog.local.note"), t("integrationsCatalog.requires.prefix")]
        : []),
      ...(component.auth === "oauth" && component.remote ? [t("integrationsCatalog.oauth.note")] : []),
    ];
    if (!needsToken && !entry.inputs && notes.length === 0) return null;
    return (
      <View testID={part(props.testID, "setup")} class="flex-col gap-3">
        <SectionHeading title={t("integrationsCatalog.detail.setup")} />
        {entry.inputs?.map((input) =>
          field(
            translate(input.labelKey),
            <Input
              testID={part(props.testID, `input-${input.id}`)}
              value={readInput(entry, input.id)}
              onChange={(next) => setInputValue(entry.id, input.id, next)}
              placeholder={input.placeholder}
              label={translate(input.labelKey)}
            />,
          ),
        )}
        {needsToken
          ? field(
              t("integrationsCatalog.token.label"),
              <View class={cx(FIELD_SURFACE, "h-8 w-full min-w-0 flex-row items-center px-2.5")}>
                <FieldEdges radius={7} />
                <NativeInput
                  testID={part(props.testID, "token")}
                  value={readToken(entry)}
                  onChange={({ value }) => setTokenValue(entry.id, value)}
                  placeholder={t("integrationsCatalog.token.placeholder")}
                  accessibilityLabel={t("integrationsCatalog.token.label")}
                  autoComplete="off"
                  autoCorrect={false}
                  autoCapitalize="none"
                  masked
                  submitBehavior="submit" class="h-[21px] flex-1 bg-transparent text-[14px] text-foreground placeholder:text-muted-foreground"
                />
              </View>,
              component.tokenHelpUrl ? <LinkText testID={part(props.testID, "token-help")} href={component.tokenHelpUrl} label={t("integrationsCatalog.token.getToken")} class="text-muted-foreground" /> : undefined,
            )
          : null}
        {needsToken && component.remote?.tokenOptional ? <Text class="text-[14px] leading-[20px] text-muted-foreground">{t("integrationsCatalog.token.optional")}</Text> : null}
        {notes.length > 0 ? <Text class="text-[14px] leading-[20px] text-muted-foreground">{notes.join(" ")}</Text> : null}
      </View>
    );
  };

  const connection = (entry: CatalogEntry, component: CatalogMcpComponent) => {
    const runtime = runtimeOf(entry);
    const disabled = mcp().servers.find((candidate) => candidate.name === entry.id)?.disabled === true;
    const offersSignIn = !disabled && (mcpSignInActive() || runtime === "needs_auth" || (component.auth === "oauth" && (runtime === "failed" || runtime === "connected")));
    const state: CardStatus = disabled
      ? { label: t("integrationsCatalog.status.disabled"), tone: "neutral" }
      : runtime === "connected"
        ? { label: t("integrationsCatalog.connection.connected"), tone: "success" }
        : runtime === "needs_auth"
          ? { label: t("integrationsCatalog.status.needsAuth"), tone: "warning" }
          : runtime === "failed"
            ? { label: t("integrationsCatalog.status.failed"), tone: "warning" }
            : { label: t("integrationsCatalog.connection.idle"), tone: "neutral" };
    return (
      <View testID={part(props.testID, "connection")} class="flex-col gap-3">
        <SectionHeading title={t("integrationsCatalog.detail.connection")} />
        <View class="rounded-xl border border-interactive-border bg-surface-elevated p-4">
          <View class="flex-row items-center gap-3">
            <BrandTile entry={entry} size="sm" vendorLogo={props.vendorLogo} />
            <Text class="min-w-0 flex-1 truncate text-[14px] leading-[20px] text-foreground">{entry.name}</Text>
            <View testID={part(props.testID, "connection-state")} class={cx("shrink-0 flex-row items-center gap-1.5", STATUS_TEXT[state.tone])}>
              <View accessibilityElementsHidden class="size-1.5 rounded-full bg-current" />
              <Text class="text-[14px] leading-[20px]">{state.label}</Text>
            </View>
          </View>
          {offersSignIn ? (
            <View class="mt-4 border-t border-interactive-border pt-4">
              {runtime === "needs_auth" ? <Text class="mb-3 text-[14px] leading-[20px] text-muted-foreground">{t("integrationsCatalog.oauth.waiting")}</Text> : null}
              <McpOAuthSignIn
                serverName={entry.id}
                directory={directory()}
                autoStart={runtime === "needs_auth" && pendingSignInId() === entry.id}
                connectLabel={runtime === "failed" ? t("settings.mcp.page.actions.signInAgain") : runtime === "connected" ? t("settings.mcp.page.actions.authorize") : undefined}
                onConnected={() => props.mcp?.connect?.(entry.id, directory())}
                onActiveChange={(active: boolean) => mcpSignInActive.set(active)}
              />
            </View>
          ) : null}
        </View>
      </View>
    );
  };

  const componentRow = (entry: CatalogEntry, component: CatalogComponent) => {
    const installed = isComponentInstalled(entry, component);
    const href = catalogComponentHref(component);
    const rowID = part(props.testID, `component-${catalogComponentKey(component)}`);
    const detail =
      component.kind === "mcp"
        ? component.remote
          ? interpolateCatalogTokens(component.remote.url, inputsOf(entry))
          : component.local?.command.join(" ") ?? null
        : component.kind === "skill"
          ? `${component.source} · ${component.subpath}`
          : component.kind === "plugin"
            ? [component.spec, component.license].filter(Boolean).join(" · ")
            : component.gitUrl;
    return (
      <View testID={rowID} class="flex-row items-center gap-3 py-3">
        <View class="size-9 shrink-0 items-center justify-center rounded-lg bg-surface-muted text-muted-foreground">
          <Icon name={COMPONENT_ICON[component.kind]} class="size-4" />
        </View>
        <View class="min-w-0 flex-1">
          <Text class="truncate text-[14px] leading-[20px] text-foreground">{catalogComponentName(entry, component)}</Text>
          {detail ? <Text class="truncate font-mono text-[12px] leading-[16px] text-muted-foreground" style={{ direction: "ltr" }}>{detail}</Text> : null}
          {component.kind === "skill" && component.termsUrl ? <LinkText href={component.termsUrl} label={t("integrationsCatalog.component.terms")} class="mt-0.5 self-start text-muted-foreground" /> : null}
        </View>
        <View class="shrink-0 flex-row items-center gap-0.5">
          {installed ? (
            <>
              <View class="me-1 flex-row items-center gap-1 text-status-success">
                <Icon name="check" class="size-3.5" />
                <Text class="text-[12px] leading-[17px]">{t("integrationsCatalog.status.installed")}</Text>
              </View>
              <Button
                testID={part(rowID, "configure")}
                variant="ghost"
                size="icon"
                class="size-7 text-muted-foreground hover:text-foreground"
                accessibilityLabel={t("integrationsCatalog.action.configure")}
                onPress={() => configureComponent(entry, component)}
              >
                <Icon name="settings-3" class="size-4" />
              </Button>
            </>
          ) : isEntryInstalled(entry) ? (
            <Button
              testID={part(rowID, "install")}
              variant="outline"
              size="xs"
              class="me-1"
              disabled={busyId() === entry.id}
              onPress={() => {
                if (component.kind === "plugin") confirm.set({ kind: "plugin-install", entry, component });
                else void installEntry(entry, component);
              }}
              label={t("integrationsCatalog.action.install")}
            />
          ) : null}
          {href ? (
            <View testID={part(rowID, "source")} role="link" class="size-7 items-center justify-center rounded-[7px] text-muted-foreground hover:bg-btn-ghost-bg-hover hover:text-foreground" accessibilityLabel={t("integrationsCatalog.info.source")} onPress={() => void openUrl(href)}>
              <Icon name="external-link" class="size-4" />
            </View>
          ) : null}
        </View>
      </View>
    );
  };

  const componentGroup = (entry: CatalogEntry, kind: CatalogComponent["kind"], titleKey: I18nKey) => {
    const components = entry.components.filter((component) => component.kind === kind);
    if (components.length === 0) return null;
    return (
      <View>
        <SectionHeading title={translate(titleKey)} count={kind === "mcp" ? undefined : components.length} />
        {components.map((component, index) => (
          <View>
            {index > 0 ? <View class="h-px bg-interactive-border" /> : null}
            {componentRow(entry, component)}
          </View>
        ))}
      </View>
    );
  };

  const headerActions = (entry: CatalogEntry) => {
    const isBusy = busyId() === entry.id;
    if (!isEntryInstalled(entry)) {
      return (
        <Button testID={part(props.testID, "detail-install")} size="lg" disabled={isBusy || !canInstallEntry(entry)} onPress={() => requestInstall(entry)}>
          <Icon name={isBusy ? "loader-4" : "add"} class={cx("size-4", isBusy && "animate-spin")} />
          <Text>{isBusy ? t("integrationsCatalog.action.installing") : t("integrationsCatalog.action.install")}</Text>
        </Button>
      );
    }
    return (
      <View class="flex-row items-center gap-1.5">
        <DropdownMenu
          align="end"
          trigger={
            <Button testID={part(props.testID, "detail-more")} variant="ghost" size="icon" class="size-9 text-muted-foreground hover:text-foreground" disabled={isBusy} accessibilityLabel={t("integrationsCatalog.action.more")}>
              <Icon name="more" class="size-4" />
            </Button>
          }
        >
          <DropdownMenuItem testID={part(props.testID, "detail-uninstall")} variant="destructive" icon="delete-bin" onSelect={() => confirm.set({ kind: "uninstall", entry })} label={t("integrationsCatalog.action.uninstall")} />
        </DropdownMenu>
        <Button testID={part(props.testID, "detail-manage")} variant="outline" size="lg" onPress={() => openInSettings(entry)}>
          <Icon name="settings-3" class="size-4" />
          <Text>{t("integrationsCatalog.action.manage")}</Text>
        </Button>
      </View>
    );
  };

  const infoRow = (label: string, value: JSX.Element) => (
    <View class="flex-row gap-x-8">
      <Text class="w-32 shrink-0 text-[14px] leading-[20px] text-muted-foreground">{label}</Text>
      <View class="min-w-0 flex-1">{value}</View>
    </View>
  );

  const detail = (entry: CatalogEntry) => {
    const status = statusOf(entry);
    const component = catalogMcpComponent(entry);
    const installed = isEntryInstalled(entry);
    const mcpInstalled = Boolean(component) && isMcpInstalled(entry);
    const sources = [...new Set(entry.components.flatMap((candidate) => (candidate.kind === "skill" ? [candidate.source] : [])))];
    return (
      <View testID={part(props.testID, "detail")} class="w-full max-w-3xl self-center px-8 pb-12 pt-4">
        <View role="navigation" accessibilityLabel={t("integrationsCatalog.page.title")} class="flex-row items-center gap-1">
          <View testID={part(props.testID, "detail-back")} role="button" onPress={() => showEntry(null)} class="rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            <Text class="text-[14px] leading-[20px]">{t("integrationsCatalog.page.title")}</Text>
          </View>
          <Icon name="arrow-right-s" class="size-4 text-muted-foreground" />
          <Text class="truncate text-[14px] leading-[20px] text-foreground">{entry.name}</Text>
        </View>
        <View class="mt-8">
          <BrandTile entry={entry} size="lg" vendorLogo={props.vendorLogo} />
          <View class="mt-4 flex-row flex-wrap items-start justify-between gap-4">
            <View class="min-w-0 flex-1">
              <Text role="header" class="text-[24px] leading-[32px] font-semibold text-foreground">{entry.name}</Text>
              <Text class="mt-1 text-[14px] leading-[20px] text-muted-foreground">{translate(entry.descriptionKey)}</Text>
              <View class="mt-2 flex-row flex-wrap items-center gap-x-3 gap-y-1">
                <View class="flex-row items-center gap-1">
                  <Text class="text-[14px] leading-[20px] text-muted-foreground">{entry.publisher}</Text>
                  {entry.verified ? (
                    <View role="image" accessibilityLabel={t("integrationsCatalog.detail.official")}>
                      <Icon name="verified-badge" class="size-4 text-status-info" />
                    </View>
                  ) : null}
                </View>
                {installed || entry.status === "beta" ? (
                  <View testID={part(props.testID, "detail-status")} class={cx("flex-row items-center gap-1.5", installed ? STATUS_TEXT[status.tone] : "text-muted-foreground")}>
                    <View accessibilityElementsHidden class="size-1.5 rounded-full bg-current" />
                    <Text class="text-[14px] leading-[20px]">{installed ? status.label : t("integrationsCatalog.status.beta")}</Text>
                  </View>
                ) : null}
              </View>
            </View>
            <View class="shrink-0 flex-row items-center">{headerActions(entry)}</View>
          </View>
        </View>
        <View class="mt-10 flex-col gap-10">
          {component && !mcpInstalled ? setup(entry, component) : null}
          {component && mcpInstalled ? connection(entry, component) : null}
          <View class="flex-col gap-3">
            <SectionHeading title={t("integrationsCatalog.detail.about")} />
            <Text class="text-[14px] leading-[22.75px] text-foreground">{translate(entry.detailsKey)}</Text>
          </View>
          {componentGroup(entry, "mcp", "integrationsCatalog.group.mcp")}
          {componentGroup(entry, "skill", "integrationsCatalog.group.skills")}
          {componentGroup(entry, "plugin", "integrationsCatalog.group.plugin")}
          {componentGroup(entry, "extension", "integrationsCatalog.group.extension")}
          <View class="flex-col gap-3">
            <SectionHeading title={t("integrationsCatalog.detail.info")} />
            <View class="flex-col gap-y-2.5">
              {infoRow(t("integrationsCatalog.info.developer"), <Text class="text-[14px] leading-[20px] text-foreground">{entry.publisher}</Text>)}
              {infoRow(t("integrationsCatalog.info.category"), <Text class="text-[14px] leading-[20px] text-foreground">{entry.categories.map((target) => translate(CATEGORY_LABEL_KEY[target])).join(", ")}</Text>)}
              {component ? infoRow(t("integrationsCatalog.info.auth"), <Text class="text-[14px] leading-[20px] text-foreground">{translate(componentKindLabelKey(component))}</Text>) : null}
              {infoRow(t("integrationsCatalog.info.website"), <LinkText testID={part(props.testID, "detail-website")} href={entry.homepage} label={entry.homepage.replace(/^https?:\/\//, "")} class="text-[14px]" />)}
              {sources.map((source) => infoRow(t("integrationsCatalog.info.source"), <LinkText href={`https://github.com/${source}`} label={source} mono />))}
            </View>
          </View>
          <Text class="text-[12px] leading-[19.5px] text-muted-foreground">{t("integrationsCatalog.detail.dataNote")}</Text>
        </View>
      </View>
    );
  };

  const selectedEntry = () => {
    const id = selectedId();
    return id ? getCatalogEntry(id) : undefined;
  };

  const confirmDialog = () => {
    const request = confirm();
    if (!request) return null;
    const entry = request.entry;
    const plugin = entry.components.find((candidate): candidate is CatalogPluginComponent => candidate.kind === "plugin");
    return (
      <Dialog
        open
        onOpenChange={(next) => {
          if (!next) confirm.set(null);
        }}
      >
        <DialogContent testID={part(props.testID, "confirm")} class="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {request.kind === "plugin-install" ? t("integrationsCatalog.plugin.confirm.title", { name: entry.name }) : t("integrationsCatalog.uninstall.title", { name: entry.name })}
            </DialogTitle>
            <DialogDescription>
              {request.kind === "plugin-install"
                ? t("integrationsCatalog.plugin.confirm.description", { spec: plugin?.spec ?? "" })
                : t("integrationsCatalog.uninstall.description", { name: entry.name })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button testID={part(props.testID, "confirm-cancel")} variant="ghost" size="sm" onPress={() => confirm.set(null)} label={t("integrationsCatalog.plugin.confirm.cancel")} />
            {request.kind === "plugin-install" ? (
              <Button
                testID={part(props.testID, "confirm-install")}
                size="sm"
                disabled={busyId() === entry.id}
                onPress={() => {
                  confirm.set(null);
                  void installEntry(entry, request.component);
                }}
                label={t("integrationsCatalog.action.install")}
              />
            ) : (
              <Button
                testID={part(props.testID, "confirm-uninstall")}
                variant="destructive"
                size="sm"
                disabled={busyId() === entry.id}
                onPress={() => void uninstallEntry(entry)}
                label={t("integrationsCatalog.uninstall.confirm")}
              />
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  };

  return () => {
    if (!open()) return null;
    const entry = selectedEntry();
    return (
      <View testID={props.testID} class="absolute inset-0 z-10 flex-row bg-background">
        {rail()}
        <ScrollableOverlay
          testID={part(props.testID, "main")}
          outerClass="min-w-0 flex-1"
          ref={(ref) => {
            scroller = ref;
          }}
          onScroll={(event) => {
            if (!untracked(selectedId)) browseScrollTop = event.offset.y;
          }}
          disableHorizontal
        >
          {entry ? detail(entry) : browse()}
        </ScrollableOverlay>
        {confirmDialog()}
      </View>
    );
  };
}
