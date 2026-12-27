import { computed, effect, Image, keymap, platform, signal, Text, untracked, View } from "nsh";
import type { InputRef, JSX, ViewRef } from "nsh";
import { Input } from "nsh/base";

import type { OpenChamberSection } from "@/components/sections/openchamber/types";
import { useVoiceTab } from "@/components/sections/openchamber/voiceSettingsTabs";
import type { NodeMark } from "@/lib/locations/nodes-store";
import type { SettingsPageMeta, SettingsPageSlug } from "@/lib/settings/metadata";
import { settingsPageTitleKey } from "@/lib/settings/pageTitle";
import type { SettingsSearchResult } from "@/lib/settings/search";

import { t, template } from "../lib/i18n";
import { select } from "../state/bind";
import { phoneSurface } from "../host/phone-surface";
import { inPage } from "../web/page/seam";
import { AboutSettings } from "./about-settings";
import { AccountPage } from "./account-page";
import { AgentsPage } from "./agents-page";
import { AgentsSidebar } from "./agents-sidebar";
import { BehaviorPage } from "./behavior-page";
import { Button } from "./button";
import { CommandsPage } from "./commands-page";
import { CommandsSidebar } from "./commands-sidebar";
import { ErrorBoundary } from "./error-boundary/error-boundary";
import { ExtensionsPage } from "./extensions-page";
import { GitPage } from "./git-page";
import { icons } from "./icons";
import { Icon } from "./icon";
import { FIELD_SURFACE, FieldEdges } from "./input/input";
import { IntegrationsPage } from "./integrations-page";
import { MagicPromptsPage } from "./magic-prompts-page";
import { MagicPromptsSidebar } from "./magic-prompts-sidebar";
import { McpIcon } from "./mcp-icon";
import { McpPage } from "./mcp-page";
import { MOBILE_HEADER_BUTTON_CLASS, MOBILE_HEADER_CLASS, MOBILE_HEADER_TITLE_CLASS } from "./mobile-header/mobile-header";
import { OpenChamberPage } from "./open-chamber-page";
import { PluginsPage } from "./plugins-page";
import { ProjectsPage } from "./projects-page";
import { ProjectsSidebar } from "./projects-sidebar";
import { ProvidersPage } from "./providers-page";
import { RemoteInstancesPage } from "./remote-instances-page";
import { RoutingPage } from "./routing-page";
import { ScrollableOverlay } from "./scrollable-overlay";
import { SettingsButtons } from "./settings-buttons";
import { SettingsMachineTarget } from "./settings-machine-target";
import { SettingsPageLayout, SettingsScrollbarTopClearance } from "./settings-page-layout";
import { SETTINGS_SECTION_TITLE_CLASS, SettingsBadge } from "./settings-section";
import { SettingsSplitStage } from "./settings-split-stage";
import { SettingsMachineMark, SettingsNavGroup, SettingsTargetSelectionProvider } from "./settings-target-picker";
import type { SettingsNavGroupProps, SettingsTargetSelect } from "./settings-target-picker";
import { SkillsPage } from "./skills-page";
import { SkillsSidebar } from "./skills-sidebar";
import { SnippetsPage } from "./snippets-page";
import { SnippetsSidebar } from "./snippets-sidebar";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";
import { UsagePage } from "./usage-page";
import { UsageSidebar } from "./usage-sidebar";
import { WebSearchPage } from "./web-search-page";
import { WholeSwap } from "./whole-swap";

type MobileStage = "nav" | "page-sidebar" | "page-content";
type Group = SettingsPageMeta["group"];
type NavPage = Pick<SettingsPageMeta, "slug" | "group" | "kind"> & { icon?: keyof typeof icons; available?: boolean };
type SearchResult = Pick<SettingsSearchResult, "id" | "page" | "title" | "description" | "pageTitle">;
type Target = { area: "opencode" | "library"; machine: string | null; node?: NodeMark | null };
type NavGroupTarget = Pick<SettingsNavGroupProps, "area" | "machine" | "pending" | "hasMachines" | "nodes">;
type DetailHistory = {
  page: SettingsPageSlug | null;
  push: (slug: SettingsPageSlug) => void;
  back: () => void;
  watch: (callback: (page: SettingsPageSlug | null) => void) => () => void;
};

export type SettingsViewProps = {
  onClose?: () => void;
  forceMobile?: boolean;
  isWindowed?: boolean;
  visiblePageSlugs?: SettingsPageSlug[];
  registerBackHandler?: (handler: (() => boolean) | null) => void;
  registerSearchFocus?: (focus: (() => void) | null) => void;
  initialMobileStage?: MobileStage;
  testID?: string;
  isMobile?: boolean;
  isVSCode?: boolean;
  accountPageClosed?: boolean;
  settingsSlug?: SettingsPageSlug;
  setSettingsPage?: (slug: SettingsPageSlug) => void;
  pages?: readonly NavPage[];
  newSettingPages?: readonly SettingsPageSlug[];
  acknowledgeNewSettingPage?: (slug: SettingsPageSlug) => void;
  closeShortcut?: string | null;
  runtimeKey?: string;
  answersFor?: string;
  getSearchResults?: (query: string) => readonly SearchResult[];
  prepareSearchTarget?: (result: SearchResult, options?: { mcpProtocol: "auto" }) => string | null | Promise<string | null>;
  jumpRequest?: { page: SettingsPageSlug; itemId: string | null } | null;
  consumeJumpRequest?: (itemId: string | null) => void;
  revealSearchItem?: (id: string) => void;
  openPluginAdd?: () => void;
  target?: Target | null;
  navGroupTarget?: (group: Group) => NavGroupTarget;
  selectTarget?: SettingsTargetSelect;
  targetDialog?: JSX.Element;
  renderMachineTarget?: (area: Target["area"], scope: "checkout" | "machine", content: JSX.Element) => JSX.Element;
  detailHistory?: DetailHistory;
  onFocusPageHeading?: () => void;
  onPageVisible?: (slug: SettingsPageSlug) => void;
  onShown?: () => void;
  renderSnippetDialog?: () => JSX.Element;
  renderPage?: (slug: SettingsPageSlug) => JSX.Element | undefined;
  renderSidebar?: (slug: SettingsPageSlug, onItemSelect?: () => void) => JSX.Element | undefined;
};

const PAGE_ORDER: readonly SettingsPageSlug[] = [
  "account", "general", "appearance", "chat", "notifications", "sessions", "routing", "shortcuts", "voice",
  "integrations", "extensions", "usage", "about", "projects", "remote-instances", "tunnel", "git",
  "isolated-spaces", "providers", "web-search", "agents", "behavior", "commands", "mcp", "plugins",
  "magic-prompts", "snippets", "skills.installed", "skills.catalog",
];
const PAGE_FILLS_VIEWPORT = "min-h-0 flex-1";
const CLOSE_BUTTON_CLEARANCE = 32;
const TRACK_INSET = 8;
const PAGE_RANK = new Map(PAGE_ORDER.map((page, index) => [page, index]));
const GROUPS: readonly Group[] = ["general", "projects", "opencode", "content"];
const SECTIONS = new Map<SettingsPageSlug, OpenChamberSection>([
  ["general", "general"], ["appearance", "visual"], ["chat", "chat"], ["notifications", "notifications"], ["sessions", "sessions"],
  ["shortcuts", "shortcuts"], ["voice", "voice"], ["tunnel", "tunnel"], ["isolated-spaces", "spaces"],
]);
const BUILT_AHEAD: ReadonlySet<SettingsPageSlug> = new Set([
  "general", "appearance", "chat", "notifications", "sessions", "shortcuts", "projects",
]);
const KEEPS_ANSWERS: ReadonlySet<SettingsPageSlug> = new Set(["routing", "extensions", "web-search", "snippets", "magic-prompts"]);
const POINTER_RESTS_MS = 80;
const POINTER_GONE_MS = 300;
const part = (id: string | undefined, label: string) => id ? `${id}-${label}` : undefined;

function SettingsPageNavItem(props: {
  page: NavPage;
  selected: boolean;
  mobile: boolean;
  isNew: boolean;
  testID?: string;
  onSelect: () => void;
  onPoint: (over: boolean) => void;
}) {
  let row: ViewRef | null = null;
  const selected = computed(() => props.selected);
  const isNew = computed(() => props.isNew);
  const badged = () => props.page.slug === "tunnel" || isNew();
  const name = () => (
    <Text class={`pointer-events-none min-w-0 shrink truncate ${props.mobile ? "text-[16px] leading-[23px]" : "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]"} font-normal ${selected() ? "text-interactive-selection-foreground" : "text-foreground"}`}>{pageTitle(props.page.slug)}</Text>
  );
  return (
    <View ref={(view) => { row = view; }} testID={props.testID} role="button" focusable
      accessibilityLabel={pageName(props.page.slug, isNew())} accessibilityState={{ selected: selected() }}
      onMouseEnter={() => props.onPoint(true)} onMouseLeave={() => props.onPoint(false)}
      onPress={() => {
        if (!props.mobile) row?.focus();
        props.onSelect();
      }}
      class={`h-11 w-full flex-row items-center gap-2.5 overflow-hidden rounded-md px-3 sm:h-8 max-[1025px]:pointer-coarse:min-h-9 sm:gap-2 sm:px-2 ${selected() ? "bg-oc-selected text-interactive-selection-foreground" : "text-foreground hover:bg-interactive-hover focus-visible:bg-interactive-hover"}`}>
      {props.page.slug === "mcp" ? <McpIcon class="pointer-events-none size-[18px] shrink-0 sm:size-4" />
        : props.page.icon ? <Image src={icons[props.page.icon]} class="pointer-events-none size-[18px] shrink-0 tint-current sm:size-4" accessibilityElementsHidden /> : null}
      <If when={badged()} else={<>{name()}</>}>
        <View class="pointer-events-none min-w-0 shrink flex-row items-center gap-1.5">
          {name()}
          {props.page.slug === "tunnel" ? <SettingsBadge>{t("settings.view.badge.beta")}</SettingsBadge> : null}
          {isNew() ? <SettingsBadge>{t("settings.view.badge.new")}</SettingsBadge> : null}
        </View>
      </If>
    </View>
  );
}
const pageTitle = (page: SettingsPageSlug) => template(settingsPageTitleKey(page));
const pageName = (page: SettingsPageSlug, isNew: boolean) => [
  pageTitle(page), page === "tunnel" ? t("settings.view.badge.beta") : "", isNew ? t("settings.view.badge.new") : "",
].filter(Boolean).join(" ");

function PageSidebar(props: { slug: SettingsPageSlug; onItemSelect?: () => void }) {
  const select = () => props.onItemSelect?.();
  switch (props.slug) {
    case "projects": return <ProjectsSidebar onItemSelect={select} />;
    case "agents": return <AgentsSidebar onItemSelect={select} />;
    case "commands": return <CommandsSidebar onItemSelect={select} />;
    case "skills.installed": return <SkillsSidebar onItemSelect={select} />;
    case "usage": return <UsageSidebar onItemSelect={select} />;
    case "magic-prompts": return <MagicPromptsSidebar onItemSelect={select} />;
    case "snippets": return <SnippetsSidebar onItemSelect={select} />;
    default: return null;
  }
}

function PageContent(props: { slug: SettingsPageSlug }) {
  switch (props.slug) {
    case "projects": return <ProjectsPage />;
    case "remote-instances": return <RemoteInstancesPage />;
    case "agents": return <AgentsPage />;
    case "behavior": return <BehaviorPage />;
    case "commands": return <CommandsPage />;
    case "mcp": return <McpPage />;
    case "plugins": return <PluginsPage />;
    case "skills.installed": return <SkillsPage view="installed" />;
    case "skills.catalog": return <SkillsPage view="catalog" />;
    case "providers": return <ProvidersPage />;
    case "web-search": return <WebSearchPage />;
    case "usage": return <UsagePage />;
    case "about": return <SettingsPageLayout title={t("settings.page.about.title")} showSaveStatus={false} namedBySidebar><AboutSettings /></SettingsPageLayout>;
    case "magic-prompts": return <MagicPromptsPage />;
    case "snippets": return <SnippetsPage />;
    case "git": return <GitPage />;
    case "integrations": return <IntegrationsPage />;
    case "account": return <AccountPage />;
    case "routing": return <RoutingPage />;
    case "extensions": return <ExtensionsPage />;
    default: {
      const section = SECTIONS.get(props.slug);
      return section ? <OpenChamberPage section={section} /> : null;
    }
  }
}

export function SettingsView(props: SettingsViewProps) {
  const localSlug = signal<SettingsPageSlug>(props.settingsSlug ?? "general");
  let searchInput: InputRef | null = null;
  effect(() => {
    const register = props.registerSearchFocus;
    if (!register) return;
    untracked(() => register(() => searchInput?.focus()));
    return () => untracked(() => register(null));
  });
  const mobile = computed(() => props.forceMobile ?? props.isMobile ?? false);
  effect(() => { if (mobile()) untracked(() => props.onShown?.()); });
  const requested = () => props.settingsSlug ?? localSlug();
  const accountFallback = () => requested() === "account" && props.accountPageClosed === true;
  const slug = computed((): SettingsPageSlug => accountFallback() ? mobile() ? "home" : "general" : requested() === "home" && !mobile() ? "general" : requested());
  const metaFor = (page: SettingsPageSlug) => props.pages?.find((item) => item.slug === page);
  const meta = () => metaFor(slug());
  const split = computed(() => meta()?.kind === "split");
  const stage = signal<MobileStage>(props.initialMobileStage ?? "nav");
  const showing = computed(() => accountFallback() && mobile() ? "nav" : stage());
  const voiceTab = select(useVoiceTab, (state) => state.tab);
  const query = signal("");
  const focus = signal(false);
  const composing = signal(false);
  const activeIndex = signal(0);
  const pendingItem = signal<string | null>(null);
  const pendingPluginAdd = signal(false);
  const focusPage = signal(false);
  const resultRefs = new Map<string, ViewRef>();
  let lastSlug = slug();
  let selectionRequest = 0;

  const pages = computed(() => (props.pages ?? []).filter((page) => page.slug !== "home" && page.available !== false
    && (!props.visiblePageSlugs || props.visiblePageSlugs.includes(page.slug))
    && !(props.isVSCode && page.slug === "projects") && !(mobile() && page.slug === "shortcuts"))
    .sort((left, right) => (PAGE_RANK.get(left.slug) ?? 999) - (PAGE_RANK.get(right.slug) ?? 999)));
  const newPages = () => props.newSettingPages ?? [];
  const hasNew = () => pages().some(({ slug: page }) => newPages().includes(page));
  const searching = computed(() => query().trim() !== "");
  const search = computed(() => query().trim() ? (props.getSearchResults?.(query()) ?? []).filter((result) =>
    (!props.visiblePageSlugs || props.visiblePageSlugs.includes(result.page)) && metaFor(result.page)?.available !== false) : []);
  const grouped = computed(() => {
    const groups = new Map<SettingsPageSlug, SearchResult[]>();
    for (const result of search()) {
      const group = groups.get(result.page);
      if (group) group.push(result);
      else groups.set(result.page, [result]);
    }
    return [...groups.values()];
  });
  const ordered = computed(() => grouped().flat());
  const navMemory = () => mobile() && showing() === "nav"
    ? `settings-nav:${props.runtimeKey ?? "local"}${query().trim() ? `:search:${query().trim()}` : ""}` : null;
  const voiceDetail = () => mobile() && showing() === "page-content" && slug() === "voice" && voiceTab() !== "voice"
    ? voiceTab() === "recognition" ? "settings.voice.page.section.speechRecognition" as const : "settings.voice.page.assistant" as const
    : null;
  const isDetail = () => mobile() && showing() === "page-content" && split();
  const voiceTitle = () => {
    const key = voiceDetail();
    return key ? t(key) : null;
  };
  const backLabel = () => t(isDetail() || voiceDetail() ? "settings.view.actions.back" : "settings.view.actions.backToSettings");
  const changeQuery = (value: string) => {
    selectionRequest += 1;
    query.set(value);
    activeIndex.set(0);
  };
  const openPage = (page: SettingsPageSlug, detail = false) => {
    lastSlug = page;
    localSlug.set(page);
    props.setSettingsPage?.(page);
    if (mobile()) stage.set(page === "home" ? "nav" : !detail && metaFor(page)?.kind === "split" ? "page-sidebar" : "page-content");
  };
  const showDetail = () => {
    focusPage.set(true);
    stage.set("page-content");
    if (!props.isVSCode && !props.registerBackHandler && props.detailHistory?.page !== slug()) props.detailHistory?.push(slug());
  };
  const back = () => {
    if (voiceDetail()) useVoiceTab.getState().setTab("voice");
    else if (isDetail()) {
      if (!props.isVSCode && props.detailHistory?.page === slug()) props.detailHistory.back();
      else stage.set("page-sidebar");
    } else stage.set("nav");
  };
  const close = () => { selectionRequest += 1; props.onClose?.(); };

  async function selectResult(result: SearchResult) {
    const request = ++selectionRequest;
    const options = result.id.startsWith("mcp.") ? { mcpProtocol: "auto" as const } : undefined;
    const id = props.prepareSearchTarget ? await props.prepareSearchTarget(result, options) : result.id;
    if (request !== selectionRequest || id === null) return;
    openPage(result.page, true);
    pendingItem.set(id);
    pendingPluginAdd.set(result.id === "plugins.create");
  }

  effect(() => {
    const current = slug();
    const currentStage = showing();
    if (current !== lastSlug && current !== "home") {
      lastSlug = current;
      if (mobile() && currentStage === "nav") stage.set(metaFor(current)?.kind === "split" ? "page-sidebar" : "page-content");
    }
    if (!mobile() && requested() === "home") untracked(() => props.setSettingsPage?.("general"));
  });
  effect(() => {
    const current = slug();
    const visible = !mobile() || showing() !== "nav";
    if (!visible) return;
    untracked(() => props.onPageVisible?.(current));
  });
  effect(() => {
    const current = slug();
    if (mobile() && showing() === "nav" || !newPages().includes(current) || !pages().some((page) => page.slug === current)) return;
    untracked(() => props.acknowledgeNewSettingPage?.(current));
  });
  effect(() => {
    const register = props.registerBackHandler;
    if (!register) return;
    register(() => {
      if (!mobile() || showing() === "nav") return false;
      back();
      return true;
    });
    return () => register(null);
  });
  effect(() => {
    if (!mobile() || props.isVSCode || props.registerBackHandler) return;
    return props.detailHistory?.watch((page) => {
      if (split() && showing() !== "nav") stage.set(page === slug() ? "page-content" : "page-sidebar");
    });
  });
  effect(() => {
    const request = props.jumpRequest;
    if (!request) return;
    untracked(() => {
      selectionRequest += 1;
      props.consumeJumpRequest?.(request.itemId);
      openPage(request.page, true);
      pendingItem.set(request.itemId);
    });
  });
  effect(() => {
    if (mobile() && showing() !== "page-content") return;
    const item = pendingItem();
    const addPlugin = pendingPluginAdd();
    const focusHeading = focusPage();
    untracked(() => {
      if (item) {
        pendingItem.set(null);
        props.revealSearchItem?.(item);
      }
      if (addPlugin) {
        pendingPluginAdd.set(false);
        props.openPluginAdd?.();
      }
      if (focusHeading) {
        focusPage.set(false);
        props.onFocusPageHeading?.();
      }
    });
  });
  effect(() => {
    const count = search().length;
    if (untracked(activeIndex) >= count) activeIndex.set(Math.max(0, count - 1));
  });
  const position = (result: SearchResult) => ordered().indexOf(result);
  const move = (delta: number) => {
    const results = ordered();
    if (!results.length) return;
    const index = (activeIndex() + delta + results.length) % results.length;
    activeIndex.set(index);
    resultRefs.get(results[index].id)?.reveal({ vertical: "nearest", animated: false });
  };
  effect(() => {
    if (!focus() || composing()) return;
    // An empty search field leaves Escape to the window, as React's handler returns without
    // preventing it and the dialog closes. NSH's text field keeps Escape for itself, so the
    // windowed view closes here.
    if (!query().trim()) {
      const close = props.isWindowed ? props.onClose : undefined;
      if (!close) return;
      return keymap.bind({ escape: () => close() }, { when: "always", forFocus: true, overFocused: true });
    }
    return keymap.bind({
      up: () => move(-1),
      down: () => move(1),
      escape: () => changeQuery(""),
    }, { when: "always", forFocus: true, overFocused: true });
  });

  const resultRow = (result: () => SearchResult) => (
    <View testID={part(props.testID, `result-${result().id}`)} role="button" onPress={() => void selectResult(result())}
      onMouseMove={() => activeIndex.set(position(result()))}
      ref={(view) => { resultRefs.set(untracked(result).id, view); }}
      class={`w-full flex-col rounded-md px-2 text-start focus-visible:ring-2 focus-visible:ring-ring ${result().description ? "min-h-11 py-1.5" : "py-2"} ${position(result()) === activeIndex() ? "bg-interactive-selection" : "hover:bg-interactive-hover"}`}>
      <Text class="truncate text-[13.5px] leading-[20px] text-foreground max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">{result().title}</Text>
      <If when={result().description}>
        <Text class="line-clamp-2 text-[12px] leading-[17px] text-muted-foreground max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">{result().description}</Text>
      </If>
    </View>
  );

  const resultRows = () => (
    <If when={grouped().length > 0} else={<Text class="px-2 py-6 text-center text-[16px] leading-[24px] text-muted-foreground">{t("settings.view.search.noResults")}</Text>}>
      <Each of={grouped()} key={(group) => group[0].page}>
        {(group) => (
          <View class="gap-0.5">
            <Text class="px-2 pb-0.5 pt-2 text-[12px] leading-[17px] font-medium text-muted-foreground max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">{group()[0].pageTitle}</Text>
            {platform.os === "web"
              ? <Each of={group()} key={(result) => result.id}>{resultRow}</Each>
              : group().map((result) => resultRow(() => result))}
          </View>
        )}
      </Each>
    </If>
  );

  const navGroups = computed(() => GROUPS.map((group) => ({ group, pages: pages().filter((page) => page.group === group) }))
    .filter(({ pages: groupPages }) => groupPages.length > 0));
  const buildsAhead = !inPage();
  const likely = signal<SettingsPageSlug | null>(null);
  let pointing: ReturnType<typeof setTimeout> | undefined;
  const point = (page: SettingsPageSlug, over: boolean) => {
    if (!buildsAhead) return;
    clearTimeout(pointing);
    const next = over && BUILT_AHEAD.has(page) ? page : null;
    pointing = setTimeout(() => likely.set(next), next ? POINTER_RESTS_MS : POINTER_GONE_MS);
  };
  effect(() => {
    slug();
    searching();
    mobile();
    untracked(() => likely.set(null));
    return () => clearTimeout(pointing);
  });
  const navRow = (page: () => NavPage) => page().icon || page().slug === "mcp" ? (
    <SettingsPageNavItem testID={part(props.testID, `nav-${page().slug}`)} page={page()}
      selected={slug() === page().slug && !(mobile() && showing() === "nav")}
      mobile={mobile()} isNew={newPages().includes(page().slug)} onPoint={(over) => { if (!mobile()) point(page().slug, over); }}
      onSelect={() => {
        selectionRequest += 1;
        openPage(page().slug);
      }} />
  ) : null;
  const pageRows = () => (
    <Each of={navGroups()} key={({ group }) => group}>
      {(entry, index) => {
        const target = computed(() => props.isVSCode ? undefined : props.navGroupTarget?.(entry().group));
        return (
          <SettingsNavGroup group={entry().group} first={index() === 0} mobile={mobile()}
            area={target()?.area} machine={target()?.machine} pending={target()?.pending} hasMachines={target()?.hasMachines} nodes={target()?.nodes}>
            <Each of={entry().pages} key={(page) => page.slug}>{navRow}</Each>
          </SettingsNavGroup>
        );
      }}
    </Each>
  );

  const nav = () => (
    <View class="h-full flex-col overflow-hidden">
      <View class={mobile() ? "px-2 pt-1" : "px-4 pt-3"}>
        <View class={mobile() ? "h-9 flex-row items-center gap-2 border-b border-edge-muted px-2.5 text-muted-foreground"
          : `${FIELD_SURFACE} h-7 flex-row items-center gap-1.5 ps-2 pe-1 text-muted-foreground`}>
          {mobile() ? null : <FieldEdges radius={6} />}
          <Image src={icons.search} class="size-3.5 shrink-0 tint-current" accessibilityElementsHidden />
          <Input ref={(node: InputRef) => { searchInput = node; }} testID={part(props.testID, "search")} value={query()} placeholder={t("settings.view.search.placeholder")}
            accessibilityLabel={t("settings.view.search.aria")} onChange={({ value }) => changeQuery(value)}
            onFocus={() => focus.set(true)} onBlur={() => { focus.set(false); composing.set(false); }}
            onCompositionChange={({ composing: value }) => composing.set(value)}
            submitBehavior="submit" onSubmit={() => { const item = ordered()[activeIndex()]; if (item && !composing()) void selectResult(item); }}
            class={`h-5 max-[1025px]:pointer-coarse:h-9 min-w-0 flex-1 bg-transparent text-start text-foreground placeholder:text-muted-foreground ${mobile() ? "text-[12.5px]" : "text-[13.5px]"} max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]`} />
          <If when={searching()}>
            <View testID={part(props.testID, "clear")} role="button" focusable onPress={() => changeQuery("")} accessibilityLabel={t("settings.view.search.clear")}
              class="size-7 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-interactive-hover hover:text-foreground sm:size-5 max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9">
              <Icon name="close" class="size-3.5" accessibilityElementsHidden />
            </View>
          </If>
        </View>
      </View>
      <View class="min-h-0 flex-1">
        <ScrollableOverlay memoryKey={navMemory()} outerClass="min-h-0 flex-1" disableHorizontal>
          <View class="flex-col gap-0.5 px-4 pb-2 pt-4"><If when={searching()} else={<>{pageRows()}</>}>{resultRows()}</If></View>
        </ScrollableOverlay>
      </View>
    </View>
  );
  const sidebar = (shown: SettingsPageSlug, onItemSelect?: () => void) =>
    untracked(() => props.renderSidebar?.(shown, onItemSelect)) ?? <PageSidebar slug={shown} onItemSelect={onItemSelect} />;
  const unavailable = computed(() => meta()?.available === false);
  const page = (shown: SettingsPageSlug, closed: () => boolean = unavailable) => closed() ? (
    <View class="h-full items-center justify-center px-6">
      <View class="max-w-md items-center">
        <Text class={SETTINGS_SECTION_TITLE_CLASS}>{t("settings.view.unavailable.title")}</Text>
        <Text class="mt-1 text-center text-muted-foreground">{t("settings.view.unavailable.description")}</Text>
      </View>
    </View>
  ) : untracked(() => props.renderPage?.(shown)) ?? <PageContent slug={shown} />;
  const targetArea = computed(() => props.isVSCode ? null : props.target?.area ?? null);
  const target = (area: Target["area"] | null, shown: SettingsPageSlug, content: JSX.Element) => {
    if (!area) return content;
    const scope = shown === "behavior" ? "machine" : "checkout";
    return untracked(() => props.renderMachineTarget?.(area, scope, content))
      ?? <SettingsMachineTarget area={area} scope={scope}>{content}</SettingsMachineTarget>;
  };
  const clearance = () => props.onClose ? CLOSE_BUTTON_CLEARANCE : 0;
  const desktopContent = (shown: SettingsPageSlug, hasSidebar: () => boolean, closed: () => boolean) => (
    <View class="h-full min-h-0 flex-row overflow-hidden">
      {hasSidebar() ? <View class={`h-full w-[280px] min-w-[280px] border-e border-interactive-border ${props.isVSCode ? "bg-background" : "bg-sidebar"}`}>
        <ErrorBoundary>{sidebar(shown)}</ErrorBoundary>
      </View> : null}
      <ScrollableOverlay outerClass="min-h-0 flex-1" class="bg-background" contentClass={PAGE_FILLS_VIEWPORT} verticalTrackStart={TRACK_INSET + clearance()} disableHorizontal>
        <SettingsScrollbarTopClearance.Provider value={clearance()}>
          <ErrorBoundary>{page(shown, closed)}</ErrorBoundary>
        </SettingsScrollbarTopClearance.Provider>
      </ScrollableOverlay>
    </View>
  );
  const answersFor = (shown: SettingsPageSlug) => (KEEPS_ANSWERS.has(shown) ? props.answersFor ?? null : null);
  const desktopPage = (shown: SettingsPageSlug) => {
    let area = untracked(() => slug() === shown ? targetArea() : null);
    const ownArea = computed(() => {
      if (slug() === shown) area = targetArea();
      return area;
    });
    const hasSidebar = computed(() => metaFor(shown)?.kind === "split");
    const closed = computed(() => metaFor(shown)?.available === false);
    return <>{() => target(ownArea(), shown, () => desktopContent(shown, hasSidebar, closed))}</>;
  };
  const closeButton = () => {
    if (!props.onClose) return null;
    const button = (
      <TooltipPressable testID={part(props.testID, "close")} role="button" focusable onPress={close}
        accessibilityLabel={t("settings.view.actions.closeSettings")}
        class={mobile() ? MOBILE_HEADER_BUTTON_CLASS : "size-7 max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-interactive-hover/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"}>
        <Icon name="close" class={`${mobile() ? "size-5" : "size-4"} tint-current`} accessibilityElementsHidden />
      </TooltipPressable>
    );
    const shortcut = props.closeShortcut;
    return <Tooltip content={<Text>{shortcut ? t("settings.view.actions.closeSettingsWithShortcut", { shortcut }) : t("settings.view.actions.closeSettings")}</Text>}>{button}</Tooltip>;
  };

  return (
    <SettingsTargetSelectionProvider select={props.selectTarget} dialog={props.targetDialog}>
      {untracked(() => props.renderSnippetDialog?.())}
      <SettingsButtons.Provider value={phoneSurface}>
        <View testID={props.testID} class="relative h-full min-h-0 flex-col overflow-hidden bg-background">
          {mobile() ? (
            <View class={`${MOBILE_HEADER_CLASS} bg-background ${showing() === "nav" ? "" : "border-b border-edge"}`}>
              {showing() !== "nav" ? (
                <Button testID={part(props.testID, "back")} variant="ghost" size="icon" onPress={back} class={MOBILE_HEADER_BUTTON_CLASS} accessibilityLabel={backLabel()}>
                  <Icon name="arrow-left" class="size-5" accessibilityElementsHidden />
                </Button>
              ) : null}
              <View class="min-w-0 flex-1 flex-row items-center gap-2 px-1">
                <Text class={`min-w-0 shrink truncate ${MOBILE_HEADER_TITLE_CLASS} max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]`}>{showing() === "nav" ? t("settings.view.home.title") : voiceTitle() ?? pageTitle(slug())}</Text>
                {showing() !== "nav" && props.target?.machine && !props.isVSCode ? <SettingsMachineMark machine={props.target.machine} node={props.target.node} /> : null}
                {showing() === "nav" && hasNew() ? <SettingsBadge>{t("settings.view.badge.new")}</SettingsBadge> : null}
              </View>
              {closeButton()}
            </View>
          ) : props.onClose ? <View class={`pointer-events-auto absolute end-0.5 z-50 ${props.isWindowed ? "top-0.5" : "top-1"}`}>{closeButton()}</View> : null}
          <View class="min-h-0 flex-1 flex-row overflow-hidden">
            {mobile() ? (
              showing() === "nav" ? <View class="min-h-0 flex-1 overflow-hidden bg-background"><ErrorBoundary>{nav()}</ErrorBoundary></View>
                : target(targetArea(), slug(), () => split() ? <SettingsSplitStage showSidebar={showing() === "page-sidebar"} sidebar={sidebar(slug(), showDetail)} content={showing() === "page-content" ? page(slug()) : null} />
                  : <ScrollableOverlay outerClass="min-h-0 flex-1" class="bg-background" contentClass={PAGE_FILLS_VIEWPORT} disableHorizontal><ErrorBoundary>{page(slug())}</ErrorBoundary></ScrollableOverlay>)
            ) : (
              <>
                <View class={`h-full min-h-0 w-36 min-w-36 flex-col overflow-hidden border-e border-interactive-border sm:w-64 sm:min-w-64 ${props.isVSCode ? "bg-background" : "bg-sidebar"}`}><ErrorBoundary>{nav()}</ErrorBoundary></View>
                <View class="relative min-w-0 flex-1 overflow-hidden bg-background"><WholeSwap page={slug()} likely={likely()} answersFor={answersFor} onShown={props.onShown}>{desktopPage}</WholeSwap></View>
              </>
            )}
          </View>
        </View>
      </SettingsButtons.Provider>
    </SettingsTargetSelectionProvider>
  );
}
