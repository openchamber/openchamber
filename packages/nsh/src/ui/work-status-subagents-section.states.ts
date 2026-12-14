import type { SubagentRow } from "@/components/chat/work-status/useSubagentRows";
import type { Session } from "@/lib/opencode/model";

export const SUBAGENTS_DIRECTORY = "/workspace/openchamber";

type ChildStatus = "busy" | "idle" | "failed";

type ChildSpec = { id: string; title: string; created: number; status: ChildStatus };

export type WorkStatusSubagentsSectionState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  parentId: string;
  children: readonly ChildSpec[];
};

const session = (id: string, title: string, created: number, parentID?: string): Session => {
  const value: Session = {
    id,
    projectID: "prj",
    directory: SUBAGENTS_DIRECTORY,
    title,
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created, updated: created + 10 },
  };
  if (parentID) {
    value.parentID = parentID;
    value.agent = "explore";
  }
  return value;
};

export const subagentsParentOf = (state: WorkStatusSubagentsSectionState): Session => session(state.parentId, `Parent of ${state.id}`, 100);

export const subagentsChildrenOf = (state: WorkStatusSubagentsSectionState): Session[] =>
  state.children.map((child) => session(child.id, child.title, child.created, state.parentId));

const rank = (status: ChildStatus) => (status === "busy" ? 1 : 3);

export const subagentRowsOf = (state: WorkStatusSubagentsSectionState): SubagentRow[] =>
  [...state.children]
    .sort((left, right) => rank(left.status) - rank(right.status) || right.created - left.created)
    .map((child) => ({
      child: session(child.id, child.title, child.created, state.parentId),
      blocked: false,
      asked: false,
      busy: child.status === "busy",
      waitingOnBackground: false,
      failed: child.status === "failed",
      done: child.status === "idle",
      finished: child.status !== "busy",
      detached: true,
      identity: "explore",
      agent: "explore",
      modelName: undefined,
      effort: null,
      cost: 0,
      tokens: 0,
      run: null,
      reportLine: null,
    }));

const MIXED: ChildSpec[] = [
  { id: "busy", title: "Find every caller of the queue store", created: 300, status: "busy" },
  { id: "done", title: "Read the composer docs", created: 200, status: "idle" },
  { id: "failed", title: "Run the behavior net on Windows", created: 250, status: "failed" },
];

const state = (id: string, children: readonly ChildSpec[], extra: { width?: number; direction?: "ltr" | "rtl" } = {}): WorkStatusSubagentsSectionState => ({
  id,
  width: extra.width ?? 360,
  direction: extra.direction ?? "ltr",
  parentId: `ses_${id}`,
  children: children.map((child) => ({ ...child, id: `ses_${id}_${child.id}` })),
});

export const workStatusSubagentsSectionStates: readonly WorkStatusSubagentsSectionState[] = [
  state("subagents-mixed", MIXED),
  state("subagents-settled", [
    { id: "a", title: "Summarize the review", created: 400, status: "idle" },
    { id: "b", title: "", created: 390, status: "idle" },
  ]),
  state("subagents-empty", []),
  state("subagents-long", [{ id: "a", title: "Rewrite every caller of the old queue store to the server-owned queue and keep the drag order", created: 500, status: "busy" }]),
  state("subagents-narrow", MIXED, { width: 200 }),
  state("subagents-rtl", [
    { id: "a", title: "ابحث عن كل المستدعين", created: 600, status: "busy" },
    { id: "b", title: "اقرأ الوثائق", created: 590, status: "idle" },
  ], { direction: "rtl" }),
];
