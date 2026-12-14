import type { SessionTodo } from "@/stores/useSessionTodosStore";

export type WorkStatusTasksSectionState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  column: 0 | 1;
  props: {
    sessionId: string | null;
    todos?: readonly SessionTodo[];
    touch?: boolean;
    expanded?: boolean;
  };
  storeState?: "loading" | "off" | "ready";
  failures?: number;
  visibleRows: number;
};

const mixed: readonly SessionTodo[] = [
  { content: "Write release notes", status: "pending" },
  { content: "Collect test results", status: "completed" },
  { content: "Publish a draft build", status: "cancelled" },
  { content: "Review keyboard navigation", status: "in_progress" },
  { content: "Check compact layout", status: "pending" },
  { content: "Verify screen reader labels", status: "in_progress" },
  { content: "Read the design notes", status: "completed" },
];

const pending: readonly SessionTodo[] = [{ content: "Prepare the review", status: "pending" }];
const touchTodos: readonly SessionTodo[] = [
  { content: "Verify on a phone", status: "in_progress" },
  { content: "Confirm the touch target", status: "completed" },
];

type CaseOptions = Partial<Omit<WorkStatusTasksSectionState, "id" | "props" | "visibleRows">>;

function frame(
  name: string,
  visibleRows: number,
  props: Omit<WorkStatusTasksSectionState["props"], "sessionId"> & { sessionId?: null } = {},
  options: CaseOptions = {},
): WorkStatusTasksSectionState {
  const id = `work-status-tasks-section-${name}`;
  return {
    id,
    width: 320,
    direction: "ltr",
    column: 0,
    ...options,
    props: { sessionId: id, ...props },
    visibleRows,
  };
}

export const workStatusTasksSectionStates: readonly WorkStatusTasksSectionState[] = [
  frame("base", 6, { todos: mixed }, { storeState: "ready" }),
  frame("pending", 1, { todos: pending }, { storeState: "ready" }),
  frame("completed", 1, { todos: [{ content: "Finish the checklist", status: "completed" }] }, { storeState: "ready" }),
  frame("narrow", 1, {
    todos: [{ content: "Relire les résultats des tests et vérifier la navigation au clavier avant la prochaine publication", status: "in_progress" }],
  }, { width: 160, storeState: "ready" }),
  frame("rtl", 2, {
    todos: [
      { content: "مراجعة نتائج الاختبارات قبل الإصدار", status: "in_progress" },
      { content: "Check /src/app.ts", status: "completed" },
    ],
  }, { direction: "rtl", storeState: "ready" }),
  frame("touch", 2, { todos: touchTodos, touch: true }, { storeState: "ready" }),
  frame("overflow", 13, {
    todos: Array.from({ length: 13 }, (_, index) => ({ content: `Review item ${index + 1}`, status: "pending" })),
  }, { column: 1, storeState: "ready" }),
  frame("stale-after-error", 1, { todos: pending }, { column: 1, storeState: "ready", failures: 1 }),
  frame("empty-label", 1, { todos: [{ content: "", status: "pending" }] }, { column: 1, storeState: "ready" }),
  frame("no-session", 0, { sessionId: null, todos: mixed }, { column: 1 }),
  frame("missing", 0, {}, { column: 1 }),
  frame("empty", 0, { todos: [] }, { column: 1, storeState: "ready" }),
  frame("cancelled-only", 0, { todos: [{ content: "Discard this task", status: "cancelled" }] }, { column: 1, storeState: "ready" }),
  frame("loading", 0, { todos: [] }, { column: 1, storeState: "loading" }),
  frame("off", 0, { todos: [] }, { column: 1, storeState: "off" }),
  frame("error", 0, { todos: [] }, { column: 1, storeState: "loading", failures: 1 }),
  frame("collapsed-active", 1, { todos: mixed, expanded: false }, { storeState: "ready" }),
  frame("collapsed-idle", 0, { todos: pending, expanded: false }, { storeState: "ready" }),
  frame("collapsed-touch-active", 1, { todos: touchTodos, touch: true, expanded: false }, { storeState: "ready" }),
  frame("collapsed-touch-idle", 0, { todos: pending, touch: true, expanded: false }, { storeState: "ready" }),
];

export function taskFrames(stateID: string | undefined) {
  const selected = workStatusTasksSectionStates.find(({ id }) => id === stateID);
  return selected ? [selected] : workStatusTasksSectionStates.filter(({ props }) => props.expanded !== false);
}
