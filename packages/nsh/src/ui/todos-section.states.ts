import type { ProjectPlanLink, ProjectTodoItem } from "@/lib/projectContextApi";
import type { TodosSectionProps } from "./todos-section";

type Inputs = Pick<TodosSectionProps, "projectPath" | "todos" | "plans" | "query" | "disabled" | "canCreateWorktree" | "sendingTodoId">;

export type TodosSectionState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Inputs;
};

const todo = (id: string, text: string, fields: Partial<ProjectTodoItem> = {}): ProjectTodoItem => ({
  id, text, completed: false, createdAt: 1, ...fields,
});

const plan: ProjectPlanLink = { id: "ship", file: "ship.md", title: "Ship the release", createdAt: 1, pinned: false };
const release = todo("release", "Review the release checklist");
const tests = todo("tests", "Run regression tests", { dependsOn: ["release"], planId: plan.id });
const done = todo("done", "Write the changelog", { completed: true, dependsOn: ["release"] });

function state(name: string, props: Partial<Inputs> = {}, width = 420, direction: "ltr" | "rtl" = "ltr"): TodosSectionState {
  return {
    id: `todos-section-${name}`,
    width,
    direction,
    props: {
      projectPath: `/workspace/todo-fixture/${name}`,
      todos: [release, tests, done],
      plans: [plan],
      query: "",
      disabled: false,
      canCreateWorktree: true,
      sendingTodoId: null,
      ...props,
    },
  };
}

export const todosSectionStates: readonly TodosSectionState[] = [
  state("base"),
  state("empty", { todos: [] }),
  state("no-match", { query: "not in the list" }),
  state("filtered", { query: "regression" }),
  state("disabled", { disabled: true }),
  state("sending", { sendingTodoId: "tests" }),
  state("no-worktree", { canCreateWorktree: false }),
  state("missing-links", { todos: [todo("missing", "Unlinked task", { dependsOn: ["unknown"], planId: "unknown" })] }),
  state("long-rtl", { todos: [todo("rtl", "راجع قائمة المهام الطويلة وضع الملاحظات بالقرب من الخطة", { planId: plan.id })] }, 230, "rtl"),
];
