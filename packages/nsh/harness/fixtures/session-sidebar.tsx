import { host, signal, View } from "nsh";

import type { SessionSidebarRow } from "@/components/session/sidebar/sessionSidebarRowModel";
import { dict } from "@/lib/i18n/messages/en";

import { sidebarPages } from "../../src/app/sidebar/pages";
import { locale, showLocale, translate, type I18nKey } from "../../src/lib/i18n";
import type { SessionProjectCollectionScroller } from "../../src/ui/session-project-collection";
import { scrollerFixtureInput, sessionProjectScrollerStates } from "../../src/ui/session-project-scroller.states";
import { SessionSidebar } from "../../src/ui/session-sidebar";
import { sessionSidebarStateOf, sidebarFixtureProject } from "../../src/ui/session-sidebar.states";
import { probe } from "../probe";

const isMessageKey = (key: string): key is I18nKey => Object.hasOwn(dict, key);

export function SessionSidebarFixture() {
  const state = sessionSidebarStateOf(String(host.params.state ?? ""));
  const worktreeOpen = signal(state.branch === "worktree");
  const query = signal(state.branch === "phone-search" ? "No matching conversation" : "");
  const translated = state.direction === "rtl";
  const ready = signal(!translated);
  if (translated) void showLocale("ar").then(() => ready.set(true));
  const record = (action: string) => probe(`${state.id}:${action}`)();
  const projects = state.hasProject ? [sidebarFixtureProject] : [];
  const pages = sidebarPages(() => !state.mobileVariant).visible;
  const collection = () => {
    const { model, actions } = scrollerFixtureInput(sessionProjectScrollerStates[0], 0, () => undefined);
    const rows: SessionSidebarRow[] = [
      { kind: "activity-header", key: "pages-header", activityKey: "pages", collapsed: false, estimateSize: 28 },
      ...pages().map((page): SessionSidebarRow => ({ kind: "page", key: `page:${page.id}`, pageId: page.id, open: page.open, estimateSize: 32 })),
      { kind: "empty", emptyKind: "sidebar", key: "sidebar-empty", estimateSize: 36 },
    ];
    const rowModel = { ...model.rowModel, rows, rowIndexByKey: new Map(rows.map((row, index) => [row.key, index])) };
    return { model: { ...model, rowModel, sectionsForRender: [], projectSections: [], pages: new Map(pages().map((page) => [page.id, page])) }, scrollerActions: actions };
  };
  return (
    <View testID="fixture" class="self-start items-start bg-background p-4 text-foreground">
      <View testID={`${state.id}-frame`} style={{ width: state.width, height: state.height, direction: state.direction }}>
        {ready() ? (
          <SessionSidebar
            testID={state.id}
            isVisible={state.isVisible}
            mobileVariant={state.mobileVariant}
            hideDirectoryControls={state.phone}
            collection={state.mobileVariant ? undefined : collection()}
            topology={{
              projects, knownDirectories: new Set(projects.map(({ path }) => path)), availableWorktreesByProject: new Map(), isVSCode: false,
              worktreeMetadata: new Map(), gitBranches: new Map(), projectRepoStatus: new Map(), projectRootBranches: new Map(), lastRepoStatus: false,
            }}
            actions={{
              openProjectPicker: () => record("add-project"),
              setSessionSwitcherOpen: (open: boolean) => record(`switcher:${open}`),
              openSettings: () => record("settings"),
            }}
            phone={state.phone ? {
              searchQuery: query(), searchScope: "titles", clearSearch: () => query.set(""),
              onSearchStatusChange: (status) => record(`search:${status.kind}`),
              renderList: (list: SessionProjectCollectionScroller) => () => list.view.hasSessionSearchQuery ? list.model.searchEmptyState : list.model.emptyState,
            } : undefined}
            worktreeDialog={{
              open: worktreeOpen(),
              onOpenChange: worktreeOpen.set,
              project: state.hasProject ? sidebarFixtureProject : undefined,
            }}
            update={state.branch === "update" ? {
              available: true, runtimeType: "desktop", info: { version: "2.0.0", currentVersion: "1.0.0" },
              checkForUpdates: async () => ({ kind: "available" }),
              onDownload: () => record("download"), onRestart: () => record("restart"),
              t: (key, values) => isMessageKey(key) ? translate(key, values) : key, locale: locale(),
            } : undefined}
          />
        ) : null}
      </View>
    </View>
  );
}
