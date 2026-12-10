export const ERROR_FRAME_WIDTH = 640;

export const ERROR_MESSAGE = [
  "Cannot read properties of undefined (reading 'id')",
  "  while rendering the session list",
  "  for ~/projects/openchamber",
  "  with 3 sessions loaded",
  "  after the event stream reconnected",
  "  and the sidebar was resized",
  "  in the compact layout",
  "  with the archive open",
  "  and a draft pending",
  "  on the second window",
  "  with dark appearance",
  "  during a sync",
].join("\n");

export const errorBoundaryUnits = ["error-boundary", "error-boundary-details"] as const;

export type ErrorBoundaryUnit = (typeof errorBoundaryUnits)[number];

export const errorTestIds = {
  card: "error-card",
  header: "error-header",
  title: "error-title",
  content: "error-content",
  description: "error-description",
  details: "error-details",
  summary: "error-summary",
  trace: "error-trace",
  actions: "error-actions",
  retry: "error-retry",
  copy: "error-copy",
};
