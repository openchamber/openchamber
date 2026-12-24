import "../../src/host/install";

import { computed, host, mount, signal, Text, View } from "nsh";

import type { SessionSidebarRow } from "@/components/session/sidebar/sessionSidebarRowModel";

import { SessionProjectScroller } from "../../src/ui/session-project-scroller";
import { SortableProjectItem } from "../../src/ui/sortable-items";
import { scrollerFixtureInput, scrollerState } from "../../src/ui/session-project-scroller.states";

const FIXTURE = scrollerFixtureInput(scrollerState("session-project-scroller-projects"), 0, () => undefined);
const GROUP = FIXTURE.model.sectionsForRender[0].groups[1];

mount(() => {
  const order = signal(Array.from({ length: 40 }, (_, index) => `p${index + 1}`));
  const folded = signal(false);
  const blocks = signal<readonly ("pinned" | "work")[]>(host.params.sections === true ? ["pinned", "work"] : []);
  const log = signal<string[]>([]);
  const note = (line: string) => log.update((lines) => [...lines, line]);
  const input = computed(() => {
    const sections = order().map((id) => ({ project: { id, normalizedPath: `/work/${id}`, label: `Project ${id}` }, groups: [] }));
    const projectRows = sections.flatMap((section): SessionSidebarRow[] => [
      { kind: "project-header", key: `project:${section.project.id}:header`, estimateSize: 29, section, collapsed: folded() },
      ...(folded() ? [] : [1, 2, 3].map((index): SessionSidebarRow => ({
        kind: "group-header", key: `${section.project.id}:${index}`, estimateSize: 29,
        group: { ...GROUP, id: `${section.project.id}-${index}`, label: `Branch ${section.project.id}-${index}` },
        groupKey: `${section.project.id}:${index}`, projectId: section.project.id, collapsed: true, empty: false, allSessions: [], depth: 0, mixed: false, detailed: false,
      }))),
    ]);
    const rows = [...blocks().map((activityKey): SessionSidebarRow => ({
      kind: "activity-header", key: `activity:${activityKey}:header`, estimateSize: 29, activityKey, collapsed: folded(),
    })), ...projectRows];
    const rowModel = { ...FIXTURE.model.rowModel, rows, rowIndexByKey: new Map(rows.map((row, index) => [row.key, index])) };
    return { ...FIXTURE, model: { ...FIXTURE.model, rowModel, sectionsForRender: sections, projectSections: sections, savedSectionIds: new Set<string>(blocks()) } };
  });
  const actions = {
    ...FIXTURE.actions,
    onBlockDragChange: (kind: "project" | "section" | null) => {
      folded.set(kind !== null);
      note(`drag:${String(kind)}`);
    },
    moveSection: (id: string, target: string) => {
      note(`section:${id}:${target}`);
      blocks.update((ids) => [...ids].reverse());
    },
    reorderProjects: (from: number, to: number) => {
      note(`move:${from}:${to}`);
      order.update((ids) => {
        const next = [...ids];
        next.splice(to, 0, ...next.splice(from, 1));
        return next;
      });
    },
  };
  const ignore = () => undefined;
  if (host.params.header === true) return (
    <View class="w-[320px] px-4">
      <SortableProjectItem testID="project" id="p1" projectLabel="Project p1" projectDescription="/work/p1" isCollapsed isRepo={false} openSidebarMenuKey={null} setOpenSidebarMenuKey={ignore}
        onToggle={ignore} onNewSession={ignore} sortable={{ start: () => true, move: ignore, step: ignore, finish: ignore }} />
    </View>
  );
  return (
    <View class="h-[600px] w-[320px] flex-col">
      <Text>{`log:${log().join("|")}`}</Text>
      <View class="min-h-0 flex-1"><SessionProjectScroller testID="list" model={input().model} view={input().view} actions={actions} /></View>
    </View>
  );
});
