import { WORK_STATUS_SECTION_IDS } from "@/components/chat/work-status/sections";
import type { WorkStatusPanelSectionId, WorkStatusSectionId } from "@/components/chat/work-status/sections";

export const WORK_STATUS_SECTIONS_FRAME = { width: 640, height: 720 };
export const WORK_STATUS_SECTIONS_DIALOG_ID = "work-status-sections-dialog";

export type WorkStatusSectionsSeed = {
  workStatusSectionOrder: WorkStatusPanelSectionId[];
  workStatusHiddenSections: WorkStatusPanelSectionId[];
  mobileWorkStatusHiddenSections: WorkStatusPanelSectionId[];
  isMobile: boolean;
};

export const workStatusSectionsSeed: WorkStatusSectionsSeed = {
  workStatusSectionOrder: [...WORK_STATUS_SECTION_IDS],
  workStatusHiddenSections: ["telemetry"],
  mobileWorkStatusHiddenSections: ["subagents"],
  isMobile: false,
};

export const workStatusSectionsUnavailable: readonly WorkStatusSectionId[] = ["workflows", "tasks"];
