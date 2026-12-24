import type { WorkflowRun } from "@/lib/workflows/model";

export const fixtureLocale = "uk";
export const frameHeight = 352;

type State = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  directory: string | null;
  run?: WorkflowRun;
};

export const agentDirectory = "/workspace/mobile-agent";

const waiting = (id: string, width: number, direction: State["direction"]): State => {
  const directory = `/workspace/${id}`;
  return {
    id,
    width,
    direction,
    directory,
    run: {
      id,
      parentSessionId: null,
      directory,
      name: "Перевірка результатів тривалого запуску в окремій робочій теці",
      description: "",
      state: "running",
      attempt: 0,
      createdAt: 1,
      currentPhase: null,
      phases: [],
      agents: [{
        key: id,
        label: "Перевірка результатів",
        phase: null,
        state: "running",
        sessionId: `ses_${id}`,
        directory: agentDirectory,
      }],
      steps: [],
      questions: [],
      logs: [],
    },
  };
};

export const mobileWorkflowsPanelStates: readonly State[] = [
  waiting("mobile-workflows-panel-base", 390, "ltr"),
  waiting("mobile-workflows-panel-narrow", 256, "ltr"),
  waiting("mobile-workflows-panel-rtl", 390, "rtl"),
  { id: "mobile-workflows-panel-empty", width: 390, direction: "ltr", directory: "/workspace/empty" },
  { id: "mobile-workflows-panel-no-directory", width: 390, direction: "ltr", directory: null },
];

export const agentRowID = (id: string) => `${id}-panel-run-agents-agent-${id}`;
