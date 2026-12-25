import type { OverviewRemoveOutcome } from "@/components/overview/overviewActions";
import type { OverviewData } from "@/components/overview/useOverviewData";
import type { I18nKey } from "@/lib/i18n";
import type { OverviewDoneSignal, OverviewSessionSections, OverviewVeto } from "@/lib/overview/overviewModel";

import type { IconName } from "./icon";

export type Layout = "page" | "mobile";

export type Mark = { icon: IconName; color: string; tint?: boolean };
export const UI_LABEL = "text-[13.5px] leading-[20px]";
export const MICRO = "text-[12px] leading-[17px]";

export const SIGNAL_KEY = {
  merged: "overview.signal.merged",
  issueClosed: "overview.signal.issueClosed",
  issueDropped: "overview.signal.issueDropped",
  hint: "overview.signal.hint",
} satisfies Record<OverviewDoneSignal, I18nKey>;

export const VETO_KEY = {
  failed: "overview.veto.failed",
  suggestion: "overview.veto.suggestion",
  uncommitted: "overview.veto.uncommitted",
} satisfies Record<OverviewVeto, I18nKey>;

export const LEFT_AS_IS_KEY = {
  busy: "overview.toast.busy",
  inUse: "overview.toast.inUse",
  unknown: "overview.toast.unknown",
  changed: "overview.toast.changed",
} satisfies Record<Exclude<OverviewRemoveOutcome["kind"], "removed" | "failed">, I18nKey>;

export type SectionId = "waiting" | "running" | "done" | "working" | "cleanup";

export type WorkingRow = OverviewSessionSections["working"][number];
export type ProjectGroup = { label: string; color: string | null; rows: WorkingRow[]; stalled: number };

export const groupByProject = (data: OverviewData, sections: OverviewSessionSections): ProjectGroup[] => {
  const groups = new Map<string, ProjectGroup>();
  for (const row of [...sections.working, ...sections.stalled]) {
    const project = data.projectOf(row.session);
    let group = groups.get(project.label);
    if (!group) {
      group = { label: project.label, color: project.color, rows: [], stalled: 0 };
      groups.set(project.label, group);
    }
    group.rows.push(row);
    if (row.stalled) group.stalled += 1;
  }
  return [...groups.values()].sort((left, right) => right.rows.length - left.rows.length);
};
const EMPTY_SECTIONS: OverviewSessionSections = { waiting: [], running: [], done: [], working: [], stalled: [] };

export const NOT_READY: OverviewData = {
  ready: false,
  failed: false,
  sections: EMPTY_SECTIONS,
  leftOut: [],
  cleanup: [],
  worktreeOf: () => null,
  gitOf: () => null,
  sessionsIn: () => [],
  isWorktreeInUse: () => false,
  projectOf: () => ({ label: "", color: null }),
  machineOf: () => null,
  refreshGit: () => undefined,
};
