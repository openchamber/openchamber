type OpenSubtaskButtonState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  agent: string | undefined;
  agentLabel?: string;
  route: "panel" | "mobile" | "pinned" | "none";
};

export const openSubtaskButtonLocale = "fr";
export const openSubtaskButtonDirectory = "/repo";

export const openSubtaskButtonStates: readonly OpenSubtaskButtonState[] = [
  { id: "open-subtask-button-base", width: 320, direction: "ltr", agent: "explore", agentLabel: "Explore", route: "panel" },
  { id: "open-subtask-button-default-agent", width: 320, direction: "ltr", agent: undefined, route: "panel" },
  { id: "open-subtask-button-empty-agent", width: 320, direction: "ltr", agent: "", agentLabel: "", route: "panel" },
  { id: "open-subtask-button-mobile", width: 320, direction: "ltr", agent: "build", agentLabel: "Build", route: "mobile" },
  { id: "open-subtask-button-pinned", width: 320, direction: "ltr", agent: "plan", agentLabel: "Plan", route: "pinned" },
  { id: "open-subtask-button-no-directory", width: 320, direction: "ltr", agent: "review", agentLabel: "Review", route: "none" },
  { id: "open-subtask-button-narrow", width: 144, direction: "ltr", agent: "analyse de la documentation du projet", agentLabel: "Analyse de la documentation du projet", route: "panel" },
  { id: "open-subtask-button-rtl", width: 320, direction: "rtl", agent: "recherche", agentLabel: "Recherche", route: "panel" },
];
