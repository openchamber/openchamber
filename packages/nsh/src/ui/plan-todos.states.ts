import type { ProjectRef, ProjectTodoItem } from "@/lib/projectContextApi";

export type PlanTodosState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  projectRef: ProjectRef;
  planId: string;
  todos?: ProjectTodoItem[];
  defaultOpen?: boolean;
  loading?: boolean;
  error?: string;
  failSave?: boolean;
};

export const planTodosFixtureLocale = "uk";
export const planTodosFixtureTitle = "Завдання";
export const planTodosFixtureError = "Не вдалося зберегти нотатки проєкту";
export const planTodosErrorID = "plan-todos-save-error";

const PLAN = "main";
const OTHER = "other";

function todo(id: string, text: string, options: Partial<Pick<ProjectTodoItem, "completed" | "planId" | "dependsOn">> = {}): ProjectTodoItem {
  return { id, text, completed: false, createdAt: 0, planId: PLAN, ...options };
}

const mainTodos = [
  todo("review", "Перевірити зміни", { dependsOn: ["api", "assets", "unknown", "draft"] }),
  todo("draft", "Підготувати чернетку", { completed: true, dependsOn: ["api"] }),
  todo("api", "Оновити API", { planId: OTHER }),
  todo("assets", "Зібрати ресурси", { planId: OTHER }),
  todo("publish", "Опублікувати план", { dependsOn: ["draft"] }),
];

function state(name: string, options: Omit<PlanTodosState, "id" | "projectRef" | "planId">): PlanTodosState {
  const id = `plan-todos-${name}`;
  return { id, projectRef: { id, path: `/fixtures/${id}` }, planId: PLAN, ...options };
}

export const planTodosStateColumns: readonly (readonly PlanTodosState[])[] = [
  [
    state("open", { width: 320, direction: "ltr", todos: mainTodos }),
    state("collapsed", { width: 320, direction: "rtl", todos: mainTodos, defaultOpen: false }),
    state("missing", { width: 320, direction: "ltr" }),
    state("empty", { width: 320, direction: "ltr", todos: [todo("api", "Інший план", { planId: OTHER })] }),
    state("loading", { width: 320, direction: "ltr", todos: [], loading: true }),
    state("failed", { width: 320, direction: "ltr", todos: [], error: "Project unavailable" }),
    state("save-fails", { width: 320, direction: "ltr", todos: [todo("test", "Перевірити збереження")], failSave: true }),
    state("all-done", { width: 320, direction: "ltr", todos: [todo("done", "План готовий", { completed: true })] }),
  ],
  [
    state("narrow", {
      width: 180, direction: "ltr",
      todos: [todo("long", "Звірити переклад і перевірити, як довгий опис завдання переноситься у вузькому вікні.")],
    }),
    state("rtl", {
      width: 320, direction: "rtl",
      todos: [todo("verify", "تحقق من التغييرات قبل النشر", { dependsOn: ["merge"] }), todo("merge", "دمج التغييرات")],
    }),
    state("overflow", {
      width: 320, direction: "ltr",
      todos: Array.from({ length: 7 }, (_, index) => todo(`step-${index + 1}`, `Крок ${index + 1}`)),
    }),
  ],
];

export const planTodosStates = planTodosStateColumns.flat();
