import { Canvas, Image, Path2D, Text, View, type ImageAsset } from "nsh";

import { MCP_DRAFT_OAUTH_UNSET } from "@/components/sections/mcp/mcpDraft";
import type { SkillsInstallRequest, SkillsInstallResponse } from "@/lib/api/skills-catalog";
import type { I18nKey } from "@/lib/i18n";
import { brandIconFor } from "@/lib/integrations-catalog/brand-icons";
import {
  catalogPluginPackageName,
  interpolateCatalogTokens,
  type CatalogCategory,
  type CatalogComponent,
  type CatalogEntry,
  type CatalogMcpComponent,
  type CatalogSkillComponent,
} from "@/lib/integrations-catalog/registry";
import type { McpServerStatus } from "@/lib/opencode/model";
import type { McpDraft } from "@/stores/useMcpConfigStore";
import type { RegistryResult } from "@/stores/usePluginsStore";

import { openUrl } from "../host/open-url";
import { formatNumberToLocaleString } from "../lib/i18n/intl";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { icons, type IconName } from "./icons";

type StatusTone = "success" | "warning" | "neutral";
export type CardStatus = { label: string; tone: StatusTone };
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
export type ConfirmRequest = { kind: "plugin-install"; entry: CatalogEntry; component?: CatalogComponent } | { kind: "uninstall"; entry: CatalogEntry };

export const EMPTY_MCP: CatalogMcpApi = { servers: [], statuses: {} };
export const EMPTY_PLUGINS: CatalogPluginApi = { entries: [], registryInfo: {} };
export const EMPTY_SKILLS: CatalogSkillApi = { installed: [] };
export const STATUS_TEXT = { success: "text-status-success", warning: "text-status-warning", neutral: "text-muted-foreground" } satisfies Record<StatusTone, string>;
export const skillReportedName = (component: CatalogSkillComponent): string => component.skillName ?? component.skillDir;
export const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

export const buildCatalogMcpDraft = (entry: CatalogEntry, component: CatalogMcpComponent, values: Record<string, string>, tokenValue: string): McpDraft => {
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
export const CATEGORY_LABEL_KEY = {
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
const TILE_SIZE = {
  sm: { tile: "size-5 rounded-[5px]", glyph: 12, icon: "size-3" },
  md: { tile: "size-10 rounded-[10px]", glyph: 22, icon: "size-[22px]" },
  lg: { tile: "size-16 rounded-2xl", glyph: 36, icon: "size-9" },
} as const;
const isIconName = (name: string): name is IconName => Object.hasOwn(icons, name);

export function BrandTile(props: { entry: CatalogEntry; size: keyof typeof TILE_SIZE; vendorLogo?: IntegrationsCatalogViewProps["vendorLogo"] }) {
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

export function SectionHeading(props: { title: string; count?: number; testID?: string }) {
  return (
    <View testID={props.testID} role="header" class="flex-row items-baseline gap-2 border-b border-interactive-border pb-2.5">
      <Text class="text-[16px] leading-[24px] font-semibold text-foreground">{props.title}</Text>
      {props.count !== undefined ? <Text class="text-[14px] leading-[20px] text-muted-foreground">{formatNumberToLocaleString(props.count, "en-US", { useGrouping: false })}</Text> : null}
    </View>
  );
}

export const REQUIRES_KEY = {
  node: "integrationsCatalog.requires.node",
  python: "integrationsCatalog.requires.python",
  docker: "integrationsCatalog.requires.docker",
} satisfies Record<"node" | "python" | "docker", I18nKey>;

export const COMPONENT_ICON = {
  mcp: "server",
  plugin: "puzzle",
  skill: "box-3",
  extension: "apps",
} satisfies Record<CatalogComponent["kind"], IconName>;

export const catalogComponentKey = (component: CatalogComponent): string => {
  if (component.kind === "skill") return `skill:${component.subpath}`;
  if (component.kind === "plugin") return `plugin:${component.spec}`;
  if (component.kind === "extension") return `extension:${component.guestId}`;
  return "mcp";
};

export const catalogComponentHref = (component: CatalogComponent): string | null => {
  if (component.kind === "skill") return `https://github.com/${component.source}/tree/HEAD/${component.subpath}`;
  if (component.kind === "plugin") return `https://www.npmjs.com/package/${catalogPluginPackageName(component.spec)}`;
  if (component.kind === "extension") return component.gitUrl;
  return null;
};

export function LinkText(props: { href: string; label: string; class?: string; testID?: string; mono?: boolean }) {
  return (
    <View testID={props.testID} role="link" onPress={() => void openUrl(props.href)} class={cx("max-w-full flex-row items-center gap-1 text-foreground transition-colors hover:text-primary-text", props.class)}>
      <Text class={cx("truncate", props.mono && "font-mono text-[12px]")} style={{ direction: "ltr" }}>
        {props.label}
      </Text>
      <Icon name="external-link" class="size-3.5 shrink-0 text-muted-foreground" />
    </View>
  );
}
