import { Text } from "nsh";

import { tightestWindow, type OpenChamberCallInput, type OpenChamberEnvelope } from "@/components/chat/message/parts/openChamberToolEnvelope";
import type { ScheduledTask } from "@/lib/scheduledTasksApi";
import type { WorkflowRun } from "@/lib/workflows/model";
import { useUIStore } from "@/stores/useUIStore";

import type { I18nKey } from "../lib/i18n";
import type { GeneratedImagesSupport } from "./generated-images";
import type { IconName } from "./icon";

type Data = OpenChamberEnvelope["data"];
type UsageWindow = NonNullable<ReturnType<typeof tightestWindow>>["window"];
export type WorkflowRunLook = { icon: IconName; color?: string; labelKey: I18nKey };

export type OpenChamberToolOutputSupport = {
  panelsAvailable?: boolean;
  images?: GeneratedImagesSupport;
  formatSchedule?: (schedule: ScheduledTask["schedule"]) => string;
  quotaDisplayMode?: "usage" | "remaining";
  formatQuotaResetLabel?: (resetAt: number | null | undefined, formatted: string | null | undefined, providerId: string) => string | null;
  formatQuotaRowValue?: (window: UsageWindow, percent: number | null) => string;
  formatWindowLabel?: (label: string) => string;
  workflowRunLook?: (state: WorkflowRun["state"]) => WorkflowRunLook;
  workflowRunDirectory?: (sessionId: string, runId: string) => string | undefined;
  openWorkflowRunInPanel?: (directory: string, sessionId: string, runId: string) => void;
  openSession?: (sessionId: string, directory: string) => void;
};
export type BodyProps = OpenChamberToolOutputSupport & { data: Data; call: OpenChamberCallInput; directory: string; isMobile: boolean };

export const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[14px] max-[1025px]:pointer-coarse:leading-[20px]";
export const panels = (props: { panelsAvailable?: boolean; isMobile: boolean }) => props.panelsAvailable ?? !props.isMobile;
export function Paragraph(props: { class?: string; children: string }) {
  return <Text class={`${META} ${props.class ?? "text-foreground"}`}>{props.children}</Text>;
}

export const isOwnProject = (call: OpenChamberCallInput, directory: string): boolean => !call.projectId && (!call.directory || call.directory === directory);

export const openKnowledge = (directory: string, tab: "todos" | "notes" | "plans" | "memory") => {
  const store = useUIStore.getState();
  store.setProjectContextTab(tab);
  store.openContextPanelTab(directory, { mode: "notes" });
};
