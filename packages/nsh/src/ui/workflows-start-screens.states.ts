export const WORKFLOWS_START_SCREENS = "workflows-start-screens";
export const WORKFLOWS_START_LOCALE = "uk";
export const WORKFLOWS_START_ERROR = `${WORKFLOWS_START_SCREENS}-save-error`;

export type WorkflowsStartScreenState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  kind: "empty" | "enable" | "pending" | "failure" | "managed";
};

function state(
  suffix: string,
  kind: WorkflowsStartScreenState["kind"],
  width: number,
  height: number,
  direction: WorkflowsStartScreenState["direction"] = "ltr",
): WorkflowsStartScreenState {
  return { id: `${WORKFLOWS_START_SCREENS}-${suffix}`, kind, width, height, direction };
}

export const workflowsStartScreensColumns = [
  [state("empty", "empty", 490, 390), state("enable", "enable", 490, 330)],
  [state("pending", "pending", 324, 245), state("narrow", "empty", 260, 510)],
  [state("rtl", "empty", 400, 390, "rtl"), state("failure", "failure", 400, 270)],
] as const;

export const workflowsStartScreensStates = workflowsStartScreensColumns.flat();
export const workflowsManagedState = state("managed", "managed", 360, 230);
