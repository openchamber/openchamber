import type { SessionSidebarRow } from "@/components/session/sidebar/sessionSidebarRowModel";
import type { SessionNode } from "@/components/session/sidebar/types";
import type { WorktreeMetadata } from "@/types/worktree";

type WorktreeRow = Extract<SessionSidebarRow, { kind: "group-header" }>;
type RunRow = Extract<SessionSidebarRow, { kind: "run" }>;
type DraftRow = Extract<SessionSidebarRow, { kind: "draft" }>;
type State = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  row: WorktreeRow | RunRow | DraftRow;
  revealed?: boolean;
  renaming?: boolean;
  removing?: boolean;
  selected?: boolean;
};

export const fixtureProject = { id: "fixture-project", path: "/workspace/project", label: "Fixture project" };
export const secondaryProject = { id: "fixture-second", path: "/workspace/second", label: "Second project" };

function node(id: string, directory: string): SessionNode {
  return {
    children: [], worktree: null,
    session: {
      id, title: "Review the changes", directory, projectID: fixtureProject.id, cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: 1, updated: 1 },
    },
  };
}

function worktree(name: string, options: { detailed?: boolean; empty?: boolean; missing?: boolean; machine?: boolean; space?: boolean; pinned?: boolean } = {}): WorktreeRow {
  const path = options.machine ? "/nodes/decafbad1234/workspace/project" : `/workspace/project/${name}`;
  const work: WorktreeMetadata = {
    path, title: "Review changes", projectDirectory: fixtureProject.path, branch: "review", label: "review",
    worktreeStatus: options.missing ? "missing" : "ready",
    pinnedAt: options.pinned ? 1 : undefined,
  };
  const sessions = options.empty ? [] : [node(`session-${name}`, path)];
  return {
    kind: "group-header", key: `row-${name}`, groupKey: `group-${name}`, projectId: fixtureProject.id,
    collapsed: !options.empty, empty: options.empty === true, allSessions: sessions.map(({ session }) => session),
    depth: options.detailed ? 0 : 1, mixed: options.detailed === true, detailed: options.detailed === true, estimateSize: 36,
    group: {
      id: name, label: options.space ? "Review space" : "review", directory: path, branch: work.branch, description: null,
      isMain: false, worktree: options.space ? null : work, sessions,
      machine: options.machine ? { name: "Build machine", nodeId: "decafbad1234", directory: path } : undefined,
      space: options.space ? { id: "cafefeed1234", name: "Review space", state: "complete", projectDirectory: fixtureProject.path, directory: path } : undefined,
    },
  };
}

function run(name: string, count: number, detailed: boolean): RunRow {
  const lanes = Array.from({ length: count }, (_, index) => {
    const identity = {
      key: name, group: { kind: "id" as const, id: "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa" },
      groupSlug: name, providerID: "openai", modelID: "fixture", index: index + 1, role: "run" as const,
    };
    return { sessionId: `${name}-lane-${index + 1}`, identity };
  });
  return {
    kind: "run", key: `row-${name}`, depth: detailed ? 0 : 1, estimateSize: 36,
    projectId: fixtureProject.id, projectLabel: fixtureProject.label, renderContext: detailed ? "timeline-mixed" : "project",
    groupDirectory: fixtureProject.path, expansionKey: `expand-${name}`, expanded: detailed, detailed,
    laneNodes: lanes.map(({ sessionId }) => node(sessionId, fixtureProject.path)), blockingSessionIds: [],
    run: {
      key: name, title: "Порівняння відповідей з довгою назвою", groupSlug: name, lanes, fusions: [],
      memberIds: lanes.map(({ sessionId }) => sessionId), providerIDs: count ? ["openai"] : [], variants: [],
      createdAt: 1, lastActivity: 1,
    },
  };
}

function draft(name: string, text: string, attached: boolean, detailed: boolean): DraftRow {
  return {
    kind: "draft", key: `row-${name}`, depth: detailed ? 0 : 1, detailed, mixed: detailed,
    projectId: detailed ? fixtureProject.id : null, estimateSize: 36,
    draft: {
      id: name, directory: fixtureProject.path, projectId: detailed ? fixtureProject.id : null,
      text, mentions: [], attachments: attached ? [{ id: "file", kind: "path", filename: "notes.txt", mimeType: "text/plain", size: 12 }] : [],
      createdAt: 1, updatedAt: 1,
    },
  };
}

const fixture = (name: string, row: State["row"], overrides: Partial<Omit<State, "id" | "row">> = {}): State => ({
  id: `mobile-work-rows-${name}`, width: 360, direction: "ltr", row, ...overrides,
});

export const mobileWorkRowsStates = [
  fixture("work", worktree("work")),
  fixture("work-detail", worktree("work-detail", { detailed: true, pinned: true }), { selected: true }),
  fixture("work-empty", worktree("work-empty", { empty: true })),
  fixture("work-remove", worktree("work-remove", { missing: true }), { removing: true }),
  fixture("work-rename", worktree("work-rename"), { renaming: true }),
  fixture("work-space", worktree("work-space", { detailed: true, space: true })),
  fixture("work-machine", worktree("work-machine", { detailed: true, machine: true })),
  fixture("run", run("run", 2, false)),
  fixture("run-detail", run("run-detail", 2, true), { direction: "rtl", width: 245, selected: true }),
  fixture("run-single", run("run-single", 1, true)),
  fixture("run-empty", run("run-empty", 0, false)),
  fixture("run-rename", run("run-rename", 1, true), { renaming: true }),
  fixture("draft", draft("draft", "Update the fixtures", false, false)),
  fixture("draft-detail", draft("draft-detail", "راجع هذه المحادثة مع الملف المرفق", true, true), { direction: "rtl", width: 245 }),
  fixture("draft-attachment", draft("draft-attachment", "", true, false)),
  fixture("draft-revealed", draft("draft-revealed", "Unsent draft", false, false), { revealed: true }),
] as const;

export type MobileWorkRowState = (typeof mobileWorkRowsStates)[number];

export function mobileWorkRowsCases(id: string) {
  return mobileWorkRowsStates.filter((state) => id ? state.id === id : !state.revealed && !state.renaming && !state.selected);
}
