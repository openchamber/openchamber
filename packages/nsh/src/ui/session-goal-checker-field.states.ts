export type SessionGoalFieldState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  field: "checker" | "max-turns";
  jevAvailable: boolean;
  disabled: boolean;
  behaviorOnly?: boolean;
};

export const sessionGoalFieldStates: readonly SessionGoalFieldState[] = [
  { id: "goal-checker", width: 560, direction: "ltr", field: "checker", jevAvailable: false, disabled: false },
  { id: "goal-max-turns", width: 560, direction: "ltr", field: "max-turns", jevAvailable: false, disabled: false },
  { id: "goal-checker-narrow", width: 280, direction: "ltr", field: "checker", jevAvailable: false, disabled: false },
  { id: "goal-checker-rtl", width: 560, direction: "rtl", field: "checker", jevAvailable: false, disabled: false },
  { id: "goal-checker-jev", width: 560, direction: "ltr", field: "checker", jevAvailable: true, disabled: false, behaviorOnly: true },
  { id: "goal-max-turns-disabled", width: 560, direction: "ltr", field: "max-turns", jevAvailable: false, disabled: true, behaviorOnly: true },
];
