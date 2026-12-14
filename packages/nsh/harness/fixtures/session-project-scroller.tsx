import { host, signal, Text, View } from "nsh";
import type { SessionSidebarRow } from "@/components/session/sidebar/sessionSidebarRowModel";

import { setLocale, t } from "../../src/lib/i18n";
import { SessionProjectScroller } from "../../src/ui/session-project-scroller";
import { scrollerFixtureInput, scrollerState } from "../../src/ui/session-project-scroller.states";
import { probe } from "../probe";

const pages = [
  { id: "source-board", label: "Issues and PRs", icon: "git-pull-request" },
  { id: "scheduled", label: "Scheduled tasks", icon: "calendar" },
  { id: "archive", label: "Archive", icon: "archive" },
  { id: "stats", label: "Stats", icon: "bar-chart" },
  { id: "integrations", label: "Integrations catalog", icon: "apps" },
];

export function SessionProjectScrollerFixture() {
  const state = scrollerState(String(host.params.state ?? ""));
  const showPages = host.params.pages === "true";
  const shown = signal(0);
  if (state.dir === "rtl") void setLocale("ar");
  return () => {
    const { model, view, actions } = scrollerFixtureInput(state, shown(), shown.set);
    const rows: SessionSidebarRow[] = showPages ? [
      { kind: "activity-header", key: "pages-header", activityKey: "pages", collapsed: false, estimateSize: 28 },
      ...pages.map((page): SessionSidebarRow => ({ kind: "page", key: `page:${page.id}`, pageId: page.id, open: false, estimateSize: 32 })),
    ] : [];
    const rowModel = showPages ? {
      ...model.rowModel, rows, rowIndexByKey: new Map(rows.map((row, index) => [row.key, index])),
      stickyHeaders: [{ kind: "activity" as const, id: "pages" as const, rowIndex: 0 }],
    } : model.rowModel;
    return <View testID="fixture" class="self-start bg-sidebar p-4 text-foreground" style={{ direction: state.dir }}>
      <View style={{ width: state.width, height: showPages ? 100 : 480 }}>
        <SessionProjectScroller testID={state.id} model={{ ...model, rowModel, pendingRemoval: state.kind === "status" && state.status === "loading",
          pages: showPages ? new Map(pages.map((page) => [page.id, { ...page, open: false, iconSrc: null, shortcut: null, toggle: probe(page.id) }])) : undefined,
          emptyState: <Text>{t("sessions.sidebar.sections.empty")}</Text>, searchEmptyState: <Text>{t("sessions.sidebar.group.empty.noArchivedSessions")}</Text>,
        }} view={view} actions={{ ...actions,
          toggleActivity: showPages ? probe("toggle-pages") : undefined,
          retryStatus: (row) => probe(`retry:${row.status.directory}:${row.groupKey}`)(),
          grantAccess: (row) => probe(`grant:${row.status.directory}`)(), reviewTrust: (directory) => probe(`trust:${directory}`)(),
          changeVisibleCount: (row, control) => shown.set(control === "more" ? row.currentCount + row.increment : 0),
          openNewSessionDraft: (options) => probe(`draft:${options?.selectedProjectId}:${options?.directoryOverride}:${options?.lead ?? false}`)(),
        }} />
      </View>
    </View>;
  };
}
