import type { AgentStatus } from "@/lib/agentStatus";

export type StatusRowState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  isWorking: boolean;
  status: AgentStatus | null;
  isGenericStatus?: boolean;
  isWaitingForPermission?: boolean;
  abortActive?: boolean;
  retryInfo?: { attempt?: number; next?: number; resetsAt?: number } | null;
  background: boolean;
};

const READING: AgentStatus = { key: "chat.agentStatus.read.count", count: 3 };

export const statusRowStates: readonly StatusRowState[] = [
  { id: "status-row-working", width: 560, direction: "ltr", isWorking: true, status: READING, background: false },
  { id: "status-row-generic", width: 560, direction: "ltr", isWorking: true, status: null, isGenericStatus: true, background: true },
  { id: "status-row-permission", width: 560, direction: "ltr", isWorking: true, status: null, isWaitingForPermission: true, background: false },
  { id: "status-row-retry", width: 560, direction: "ltr", isWorking: true, status: null, retryInfo: { attempt: 2, next: 30_000 }, background: true },
  { id: "status-row-aborting", width: 560, direction: "ltr", isWorking: true, status: READING, abortActive: true, background: true },
  { id: "status-row-idle", width: 560, direction: "ltr", isWorking: false, status: null, background: true },
  { id: "status-row-narrow", width: 160, direction: "ltr", isWorking: true, status: READING, background: true },
  { id: "status-row-rtl", width: 560, direction: "rtl", isWorking: true, status: READING, background: true },
];
