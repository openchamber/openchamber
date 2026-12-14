import { useState } from "react";

import { SessionSidebarRows } from "@/components/session/sidebar/SessionSidebarRows";
import type { SessionSidebarRow, SessionSidebarRowModel } from "@/components/session/sidebar/sessionSidebarRowModel";
import type { SessionGroup } from "@/components/session/sidebar/types";
import type { Session } from "@/lib/opencode/model";

import {
  SESSION_SIDEBAR_ROWS_GUIDE_SLOT_PX,
  SESSION_SIDEBAR_ROWS_INDENT_PX,
  sessionSidebarRowsStates,
} from "../../../src/ui/session-sidebar-rows.states";
import type { SessionSidebarFixtureRow, SessionSidebarRowsState } from "../../../src/ui/session-sidebar-rows.states";
import { Tagger } from "./tag";

const NO_PINS: ReadonlySet<number> = new Set();
const ignoreFirstVisible = () => undefined;

const sessionOf = (id: string, title: string): Session => {
  // SAFETY: the rows read only the session's identity; the fixture renders its own label.
  const session = { id, title, directory: "/repo", time: { created: 1, updated: 1 } } as Session;
  return session;
};

const groupOf = (row: SessionSidebarFixtureRow): SessionGroup => ({
  id: row.key,
  label: row.label,
  branch: null,
  description: null,
  isMain: row.group?.isMain ?? true,
  worktree: null,
  directory: "/repo",
  folderScopeKey: "/repo",
  sessions: [],
});

const realRow = (row: SessionSidebarFixtureRow): SessionSidebarRow => {
  const base = { key: row.key, estimateSize: row.estimateSize, treeGuides: row.treeGuides };
  if (row.kind === "project-header") {
    return { ...base, kind: "project-header", section: { project: { id: row.key, normalizedPath: "/repo" }, groups: [] }, collapsed: false };
  }
  if (row.kind === "group-header") {
    return {
      ...base, kind: "group-header", group: groupOf(row), groupKey: row.key, projectId: null, collapsed: false, empty: false,
      allSessions: [], depth: row.depth, mixed: false, detailed: false,
    };
  }
  return {
    ...base, kind: "session", node: { session: sessionOf(row.key, row.label), children: [], worktree: null }, depth: row.depth,
    ownsWork: false, projectId: null, ownerProjectId: null, groupDirectory: "/repo", ownerKey: null, selectionScopeKey: null,
    archived: false, renderContext: "project", secondaryMeta: null,
  };
};

function modelOf(rows: readonly SessionSidebarFixtureRow[]): SessionSidebarRowModel {
  return {
    rows: rows.map(realRow),
    selectionEntries: [],
    selectionDescendantIds: [],
    rowIndexByKey: new Map(rows.map((row, index) => [row.key, index])),
    stickyHeaders: [],
    folderDropTargets: [],
    folderAuthorityByOwner: new Map(),
    sessionById: new Map(),
    folderOwnerKeyBySessionId: new Map(),
    selectionWorks: [],
    search: false,
    searchMatchCount: 0,
  };
}

function tagRows(root: HTMLElement) {
  for (const { id } of sessionSidebarRowsStates) {
    root.querySelector(`[data-testid="${id}"]`)?.querySelectorAll<HTMLElement>("[data-sidebar-row-key]").forEach((element) => {
      if (element.dataset.sidebarGhost !== "true") element.setAttribute("data-testid", `${id}-row-${element.dataset.sidebarRowKey ?? ""}`);
    });
  }
}

function State({ state }: { state: SessionSidebarRowsState }) {
  const { id, width, height, direction, rows, projectDivider } = state;
  const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(null);
  const [model] = useState(() => modelOf(rows));
  const [byKey] = useState(() => new Map(rows.map((row) => [row.key, row])));
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ width }}>
      <div ref={setScrollElement} data-testid={id} className="bg-background" style={{ height, overflowY: "auto" }}>
        <SessionSidebarRows
          model={model}
          scrollElement={scrollElement}
          pinnedRowIndexes={NO_PINS}
          projectDivider={projectDivider}
          guideSlotStartPx={SESSION_SIDEBAR_ROWS_GUIDE_SLOT_PX}
          onFirstVisibleIndexChange={ignoreFirstVisible}
          renderRow={(row) => {
            const data = byKey.get(row.key);
            if (!data) return null;
            const header = data.kind !== "session";
            return (
              <div
                data-testid={`${id}-label-${data.key}`}
                className={`flex items-center px-2 ${header ? "h-8 font-medium" : "h-7"} text-[13px] leading-[18px] text-foreground`}
                style={{ paddingInlineStart: SESSION_SIDEBAR_ROWS_GUIDE_SLOT_PX + data.depth * SESSION_SIDEBAR_ROWS_INDENT_PX }}
              >
                <span className="truncate">{data.label}</span>
              </div>
            );
          }}
        />
      </div>
    </div>
  );
}

export function SessionSidebarRowsFixture() {
  return (
    <>
      <Tagger apply={tagRows} />
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {sessionSidebarRowsStates.map((state) => (
          <State key={state.id} state={state} />
        ))}
      </div>
    </>
  );
}
