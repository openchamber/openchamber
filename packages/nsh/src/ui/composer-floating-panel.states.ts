export type ComposerFloatingPanelState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  title: string;
  rows: readonly string[];
  compact?: boolean;
  role?: "dialog" | "region";
  maxHeight?: number;
};

export const COMPOSER_FLOATING_FRAME_HEIGHT = 260;

export const composerFloatingPanelStates: readonly ComposerFloatingPanelState[] = [
  { id: "composer-floating-panel-base", width: 640, direction: "ltr", title: "Queued messages", rows: ["Run the tests again", "Then open a pull request"], role: "region" },
  { id: "composer-floating-panel-compact", width: 640, direction: "ltr", title: "Attachments", rows: [], compact: true },
  { id: "composer-floating-panel-capped", width: 640, direction: "ltr", title: "Commands", rows: ["/review", "/plan", "/compact", "/share", "/undo", "/redo", "/models", "/agents"], maxHeight: 160, role: "dialog" },
  { id: "composer-floating-panel-wide", width: 1000, direction: "ltr", title: "A panel title long enough to show how the header truncates or wraps in the column", rows: ["One row"] },
  { id: "composer-floating-panel-narrow", width: 280, direction: "ltr", title: "Queued messages", rows: ["Run the tests again"] },
  { id: "composer-floating-panel-rtl", width: 640, direction: "rtl", title: "Queued messages", rows: ["Run the tests again"] },
];
