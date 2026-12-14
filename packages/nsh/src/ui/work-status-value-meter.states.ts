export const workStatusValueMeterLayouts = [
  { id: "desktop-ltr", direction: "ltr", touch: false },
  { id: "desktop-rtl", direction: "rtl", touch: false },
  { id: "touch-ltr", direction: "ltr", touch: true },
  { id: "touch-rtl", direction: "rtl", touch: true },
] as const;

export const workStatusValueStates = [
  { tone: "muted", text: "↑12" },
  { tone: "success", text: "9/9" },
  { tone: "error", text: "$1.284" },
  { tone: "warning", text: "$0.42" },
  { tone: "info", text: "~41 tok/s" },
] as const;

export const workStatusMeterStates = [
  { id: "zero", percent: 0, colorToken: "muted-foreground" },
  { id: "full", percent: 100, colorToken: "status-error" },
  { id: "over", percent: 125, colorToken: "status-error" },
] as const;

export const workStatusValueMeterPhases = [
  { id: "initial", percent: 0.2, colorToken: "muted-foreground", tone: undefined },
  { id: "updated", percent: 62.5, colorToken: "status-warning", tone: "warning" },
] as const;
