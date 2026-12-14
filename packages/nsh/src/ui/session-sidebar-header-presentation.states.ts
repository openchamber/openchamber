import type { SessionSidebarActivityKey } from "@/components/session/sidebar/sessionSidebarRowModel";
import type { TimelineDay } from "@/components/session/sidebar/timelineDates";

export const HEADER_UNIT = "session-sidebar-header-presentation";
export const ADD_PROJECT_BINDING = "f8";
export const ADD_PROJECT_SHORTCUT = "F8";
export const LONG_SECTION_LABEL = "Project conversations with changes waiting for a second pass";
export const ARABIC_SECTION_LABEL = "محادثات المشروع";

type Frame = { id: string; width: number; direction: "ltr" | "rtl"; unassigned?: boolean };
type Toggle = {
  collapsed: boolean;
  alwaysShowActions: boolean;
  label?: string;
  preview?: boolean;
};
type Activity = {
  kind: "activity";
  status?: boolean;
  props: Toggle & { activityKey: SessionSidebarActivityKey; loading?: boolean };
};
type Caption = { kind: "caption"; status?: boolean; props: Toggle & { addsProjects: boolean } };
type DateHeading = {
  kind: "date";
  locale?: "de";
  props: { day: TimelineDay | null; inset: number | string; className?: string };
};

type Config = Partial<Omit<Frame, "id">> & (Activity | Caption | DateHeading);

function state(id: string, config: Config): Frame & (Activity | Caption | DateHeading) {
  return { id: `${HEADER_UNIT}-${id}`, width: 320, direction: "ltr", ...config };
}

const expanded = { collapsed: false, alwaysShowActions: false };
const collapsed = { collapsed: true, alwaysShowActions: false };
const date = (dayKey: string, relation: TimelineDay["relation"], sameYear = true): TimelineDay => ({
  dayKey, dayStartMs: Date.parse(dayKey), relation, sameYear,
});

export const sessionSidebarHeaderPresentationStates = [
  state("chats", { kind: "activity", props: { ...expanded, activityKey: "chats" } }),
  state("always", { kind: "activity", props: { ...expanded, activityKey: "chats", alwaysShowActions: true, loading: true } }),
  state("pages-collapsed", { kind: "activity", props: { ...collapsed, activityKey: "pages" } }),
  state("pages-expanded", { kind: "activity", props: { ...expanded, activityKey: "pages" } }),
  state("pinned", { kind: "activity", status: true, props: { ...collapsed, activityKey: "pinned" } }),
  state("work", { kind: "activity", props: { ...expanded, activityKey: "work" } }),
  state("projects", { kind: "activity", unassigned: true, props: { ...expanded, activityKey: "timeline" } }),
  state("narrow", { kind: "activity", width: 160, props: { ...expanded, activityKey: "section:preview", label: LONG_SECTION_LABEL, preview: true } }),
  state("unnamed", { kind: "activity", props: { ...collapsed, activityKey: "section:unnamed" } }),
  state("caption", { kind: "caption", props: { ...expanded, addsProjects: false } }),
  state("caption-add", { kind: "caption", props: { ...expanded, addsProjects: true } }),
  state("rtl", { kind: "caption", direction: "rtl", status: true, unassigned: true, props: { ...collapsed, label: ARABIC_SECTION_LABEL, preview: true, addsProjects: true } }),
  state("date-empty", { kind: "date", props: { day: null, inset: 16 } }),
  state("date-today", { kind: "date", props: { day: date("2026-03-09", "today"), inset: 24, className: "pt-1.5 pb-0.5" } }),
  state("date-yesterday", { kind: "date", props: { day: date("2026-03-08", "yesterday"), inset: "1rem" } }),
  state("date-this-year", { kind: "date", props: { day: date("2026-03-08", "date"), inset: 16 } }),
  state("date-last-year", { kind: "date", direction: "rtl", props: { day: date("2025-12-31", "date", false), inset: 24 } }),
  state("date-translated", { kind: "date", locale: "de", props: { day: date("2026-03-03", "date"), inset: 16 } }),
] as const;
