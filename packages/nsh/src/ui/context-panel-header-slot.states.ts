export type ContextPanelHeaderSlotState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  placement: "default" | "inline" | "slotted" | "masked";
  label: string;
  controls?: boolean;
  empty?: boolean;
  secondLabel?: string;
};

export const headerSlotControls = {
  toggle: "Move toolbar",
  action: "Refresh",
  disabled: "Close",
};

export const contextPanelHeaderSlotStates: readonly ContextPanelHeaderSlotState[] = [
  { id: "context-panel-header-slot-active", width: 320, direction: "ltr", placement: "slotted", label: "Context", controls: true },
  { id: "context-panel-header-slot-inline", width: 320, direction: "ltr", placement: "inline", label: "Context", controls: true },
  { id: "context-panel-header-slot-default", width: 320, direction: "ltr", placement: "default", label: "Session" },
  { id: "context-panel-header-slot-masked", width: 320, direction: "ltr", placement: "masked", label: "Plan" },
  { id: "context-panel-header-slot-empty", width: 320, direction: "ltr", placement: "slotted", label: "", empty: true },
  { id: "context-panel-header-slot-multiple", width: 320, direction: "ltr", placement: "slotted", label: "Notes", secondLabel: "Tasks" },
  { id: "context-panel-header-slot-narrow", width: 140, direction: "ltr", placement: "slotted", label: "Änderungen im aktuellen Arbeitsverzeichnis überprüfen" },
  { id: "context-panel-header-slot-rtl", width: 320, direction: "rtl", placement: "slotted", label: "سياق الجلسة" },
];
