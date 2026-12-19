import type { ContextPanelTab, UIStore } from "@/stores/ui/types";

export type ContextPagesHeaderState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale?: "ar";
  props: { tab: ContextPanelTab | null; directoryKey: string | null };
};

export const contextPagesHeaderLocale = "uk";
export const contextPagesHeaderChild = "Tab strip";
export const contextPagesHeaderLongTitle = "Підсумки зустрічі про планування наступного випуску та перевірку доступності";

const list: ContextPanelTab = {
  id: "pages",
  mode: "pages",
  targetPath: null,
  targetDirectory: null,
  dedupeKey: "pages",
  label: null,
  sessionTitleFallback: null,
  readOnly: false,
  stagedDiff: false,
  diffScope: null,
  preview: false,
  ownerSessionId: null, targetSessionId: null,
  touchedAt: 0,
};

const page = (label: string | null): ContextPanelTab => ({
  ...list, id: "pages:review", targetPath: "review", dedupeKey: "pages:review", label,
});

export const contextPagesHeaderStates: readonly ContextPagesHeaderState[] = [
  { id: "context-pages-header-page", width: 320, direction: "ltr", props: { tab: page("  Design review  "), directoryKey: "/context-pages-header-page" } },
  { id: "context-pages-header-list", width: 320, direction: "ltr", props: { tab: list, directoryKey: "/context-pages-header-list" } },
  { id: "context-pages-header-untitled", width: 320, direction: "ltr", props: { tab: page("   "), directoryKey: "/context-pages-header-untitled" } },
  { id: "context-pages-header-no-directory", width: 320, direction: "ltr", props: { tab: page(null), directoryKey: null } },
  { id: "context-pages-header-narrow", width: 160, direction: "ltr", props: { tab: page(contextPagesHeaderLongTitle), directoryKey: "/context-pages-header-narrow" } },
  { id: "context-pages-header-rtl", width: 280, direction: "rtl", props: { tab: page("مراجعة التصميم"), directoryKey: "/context-pages-header-rtl" } },
  { id: "context-pages-header-below-cutoff", width: 383, direction: "ltr", props: { tab: list, directoryKey: "/context-pages-header-below-cutoff" } },
  { id: "context-pages-header-at-cutoff", width: 384, direction: "ltr", props: { tab: page("Design review"), directoryKey: "/context-pages-header-at-cutoff" } },
  { id: "context-pages-header-wide-list", width: 480, direction: "ltr", props: { tab: list, directoryKey: "/context-pages-header-wide-list" } },
  { id: "context-pages-header-no-tab", width: 320, direction: "ltr", props: { tab: null, directoryKey: null } },
  { id: "context-pages-header-other-tab", width: 320, direction: "ltr", props: { tab: { ...list, mode: "git" }, directoryKey: null } },
];

export const arabicHeader: ContextPagesHeaderState = {
  id: "context-pages-header-arabic", width: 160, direction: "rtl", locale: "ar",
  props: { tab: page("Design review"), directoryKey: "/context-pages-header-arabic" },
};

export function contextPagesHeadersFor(unit: string | null | undefined) {
  const matching = [...contextPagesHeaderStates, arabicHeader].find((state) => state.id === unit);
  return matching ? [matching] : contextPagesHeaderStates;
}

export function contextPagesHeaderFixtureTab(state: UIStore, props: ContextPagesHeaderState["props"]) {
  const panel = props.directoryKey ? state.contextPanelByDirectory[props.directoryKey] : undefined;
  return panel?.tabs.find((tab) => tab.id === panel.activeTabId) ?? props.tab;
}
