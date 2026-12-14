import type { Session } from "@/lib/opencode/model";
import type { WorkflowRun } from "@/lib/workflows/model";
import type { ChatWidth } from "@/stores/ui/types";

export const approvalFixtureLocale = "uk";
export const approvalFixtureDirectory = "/project";

export type ApprovalFixtureState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  hasColumn: boolean;
  sessions: Session[];
  runs: WorkflowRun[];
  status: "ready" | "loading" | "error";
  chatWidth?: ChatWidth;
  shown: string[];
};

function session(id: string, title: string, parentID?: string, operator = true): Session {
  return {
    id, title, parentID, projectID: "project", directory: approvalFixtureDirectory,
    cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
    metadata: parentID && operator ? { openchamber: { kind: "operator-child", parentID } } : undefined,
  };
}

function run(id: string, parentSessionId: string, name: string, state: WorkflowRun["state"] = "awaiting-approval"): WorkflowRun {
  return {
    id, parentSessionId, name, state, directory: approvalFixtureDirectory,
    description: "Перевірка змін у проєкті.", attempt: 0, createdAt: 1,
    currentPhase: null, phases: [], agents: [], steps: [], questions: [], logs: [],
  };
}

function state(name: string, make: (id: string) => Partial<Omit<ApprovalFixtureState, "id">>): ApprovalFixtureState {
  const id = `operator-child-workflow-approvals-${name}`;
  return {
    id, width: 400, direction: "ltr", hasColumn: true, status: "ready",
    sessions: [], runs: [], shown: [], ...make(id),
  };
}

export const operatorChildWorkflowApprovalsStates = [
  state("base", (id) => ({
    sessions: [session(`${id}-child`, "Робочий чат", id)],
    runs: [run("review", `${id}-child`, "Огляд змін"), run("own", id, "Власна пропозиція")],
    shown: ["review"],
  })),
  state("nested", (id) => {
    const direct = `${id}-direct`;
    const nested = `${id}-grandchild`;
    const ordinary = `${id}-ordinary`;
    return {
      sessions: [
        session(nested, "Дочірній чат", direct),
        session(direct, "Перший чат", id),
        session(ordinary, "Звичайний чат", id, false),
        session(`${id}-hidden`, "Відгалуження", ordinary),
      ],
      runs: [
        run("nested", nested, "Перевірка результату"),
        run("first", direct, "Перевірка файлів"),
        run("second", direct, "Перевірка тестів"),
        run("ordinary", ordinary, "Пропозиція зі звичайного чату"),
        run("hidden", `${id}-hidden`, "Пропозиція з відгалуження"),
      ],
      shown: ["first", "second", "nested"],
    };
  }),
  state("narrow", (id) => ({
    width: 224,
    sessions: [session(`${id}-child`, "Дуже довга назва чату для перевірки перенесення рядків і скорочення підпису", id)],
    runs: [run("long-title", `${id}-child`, "Перевірка документації")],
    shown: ["long-title"],
  })),
  state("rtl-untitled", (id) => ({
    direction: "rtl",
    sessions: [session(`${id}-child`, "", id)],
    runs: [run("untitled", `${id}-child`, "Огляд")],
    shown: ["untitled"],
  })),
  state("no-children", () => ({ hasColumn: false })),
  state("operator-root", (id) => ({
    hasColumn: false,
    sessions: [session(id, "Дочірній чат як корінь", "other-root"), session(`${id}-child`, "Онук", id)],
    runs: [run("suppressed", `${id}-child`, "Прихована пропозиція")],
  })),
  state("no-pending", (id) => ({
    sessions: [session(`${id}-child`, "Чат без запитів", id)],
    runs: [
      run("declined", `${id}-child`, "Відхилений запуск", "declined"),
      run("running", `${id}-child`, "Поточний запуск", "running"),
    ],
  })),
  state("loading", (id) => ({
    status: "loading",
    sessions: [session(`${id}-child`, "Чат із завантаженням", id)],
  })),
  state("error", (id) => ({
    status: "error",
    sessions: [session(`${id}-child`, "Чат із помилкою", id)],
  })),
  state("loading-with-approval", (id) => ({
    status: "loading",
    sessions: [session(`${id}-child`, "Чат під час оновлення", id)],
    runs: [run("loading-held", `${id}-child`, "Збережена пропозиція")],
    shown: ["loading-held"],
  })),
  state("error-with-approval", (id) => ({
    status: "error",
    sessions: [session(`${id}-child`, "Чат після невдалого оновлення", id)],
    runs: [run("error-held", `${id}-child`, "Пропозиція після помилки")],
    shown: ["error-held"],
  })),
  state("wider", (id) => ({
    width: 800,
    chatWidth: "wider",
    sessions: [session(`${id}-child`, "Чат у широкій колонці", id)],
    runs: [run("wide", `${id}-child`, "Запит на перевірку")],
    shown: ["wide"],
  })),
];

export function approvalFixtureRuns(state: ApprovalFixtureState): Record<string, WorkflowRun[]> {
  const bySession = Object.fromEntries<WorkflowRun[]>(state.sessions.map(({ id }) => [id, []]));
  for (const run of state.runs) {
    if (run.parentSessionId !== null) (bySession[run.parentSessionId] ??= []).push(run);
  }
  return bySession;
}
