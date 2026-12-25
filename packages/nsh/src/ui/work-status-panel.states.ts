import { WORK_STATUS_SECTION_IDS } from "@/components/chat/work-status/sections";

export const panelFixtures = [
  { id: "work-panel-docked", width: 340, direction: "ltr", visible: true, reserved: true, besidePanel: true, overlay: false },
  { id: "work-panel-overlay", width: 260, direction: "rtl", visible: true, reserved: false, besidePanel: false, overlay: true },
  { id: "work-panel-closed", width: 340, direction: "ltr", visible: false, reserved: false, besidePanel: false, overlay: false },
] as const;

export const hiddenExceptTelemetry = WORK_STATUS_SECTION_IDS.filter((section) => section !== "telemetry");
export const hiddenExceptSubagents = WORK_STATUS_SECTION_IDS.filter((section) => section !== "subagents");
export const hiddenEverything = [...WORK_STATUS_SECTION_IDS];
