import type { IconName } from "./icon";

type Frame = { id: string; width: number; direction: "ltr" | "rtl"; touch: boolean };

const LONG = "A status line long enough to be cut at the end of a narrow work status panel";

export const WORK_STATUS_STORED_SECTIONS = { extension: false, usage: false } satisfies Record<string, boolean>;

export type WorkStatusSectionState = Frame & { props: { title: string; icon: IconName; subject?: string; summary?: string; body: string } };

export const workStatusSectionStates: readonly WorkStatusSectionState[] = [
  { id: "wsp-section", width: 280, direction: "ltr", touch: false, props: { title: "Context", icon: "information", summary: "42%", body: "Section body" } },
  { id: "wsp-section-subject", width: 280, direction: "ltr", touch: false, props: { title: "Branch", icon: "folder", subject: "main", body: "Section body" } },
  { id: "wsp-section-bare", width: 280, direction: "ltr", touch: false, props: { title: "Tasks", icon: "folder", body: "Section body" } },
  { id: "wsp-section-touch", width: 360, direction: "ltr", touch: true, props: { title: "Context", icon: "information", summary: "42%", body: "Section body" } },
  { id: "wsp-section-long", width: 200, direction: "ltr", touch: false, props: { title: LONG, icon: "information", summary: LONG, body: "Section body" } },
  { id: "wsp-section-rtl", width: 280, direction: "rtl", touch: false, props: { title: "السياق", icon: "information", summary: "42%", body: "محتوى القسم" } },
];

export type WorkStatusCollapsibleState = Frame & {
  props: {
    sectionId: string;
    title: string;
    icon?: IconName;
    iconColor?: string;
    summary?: string;
    titleAction?: string;
    action?: string;
    actionLayout?: "inline" | "below";
    defaultExpanded?: boolean;
    collapsedContent?: string;
    body: string;
  };
};

export const workStatusCollapsibleStates: readonly WorkStatusCollapsibleState[] = [
  { id: "wsp-collapsible-collapsed", width: 280, direction: "ltr", touch: false, props: { sectionId: "wsp-collapsible-collapsed", title: "Subagents", icon: "information", summary: "3", body: "Collapsible body" } },
  { id: "wsp-collapsible-expanded", width: 280, direction: "ltr", touch: false, props: { sectionId: "wsp-collapsible-expanded", title: "Subagents", icon: "information", iconColor: "var(--status-success)", summary: "3", defaultExpanded: true, body: "Collapsible body" } },
  {
    id: "wsp-collapsible-stored",
    width: 280,
    direction: "ltr",
    touch: false,
    props: { sectionId: "extension", title: "Extension", defaultExpanded: true, actionLayout: "below", action: "Guest action", body: "Frame body" },
  },
  { id: "wsp-collapsible-title-action", width: 280, direction: "ltr", touch: false, props: { sectionId: "usage", title: "Usage", summary: "20%", titleAction: "Refresh", body: "Usage body" } },
  { id: "wsp-collapsible-inline-action", width: 280, direction: "ltr", touch: false, props: { sectionId: "wsp-collapsible-inline-action", title: "MCP", icon: "folder", action: "Add", defaultExpanded: true, body: "Collapsible body" } },
  { id: "wsp-collapsible-collapsed-content", width: 280, direction: "ltr", touch: false, props: { sectionId: "wsp-collapsible-collapsed-content", title: "Tasks", icon: "folder", collapsedContent: "2 running", body: "Collapsible body" } },
  { id: "wsp-collapsible-touch", width: 360, direction: "ltr", touch: true, props: { sectionId: "wsp-collapsible-touch", title: "Subagents", icon: "information", summary: "3", defaultExpanded: true, body: "Collapsible body" } },
  { id: "wsp-collapsible-touch-collapsed", width: 360, direction: "ltr", touch: true, props: { sectionId: "wsp-collapsible-touch-collapsed", title: "Tasks", icon: "folder", collapsedContent: "2 running", body: "Collapsible body" } },
  { id: "wsp-collapsible-long", width: 200, direction: "ltr", touch: false, props: { sectionId: "wsp-collapsible-long", title: LONG, icon: "information", summary: LONG, body: "Collapsible body" } },
  { id: "wsp-collapsible-rtl", width: 280, direction: "rtl", touch: false, props: { sectionId: "wsp-collapsible-rtl", title: "المهام", icon: "folder", summary: "٣", defaultExpanded: true, body: "محتوى" } },
];

export type WorkStatusRowState = Frame & {
  props: {
    icon?: IconName;
    iconColor?: string;
    label: string;
    value?: string;
    detail?: string;
    muted?: boolean;
    clickable?: boolean;
    ariaLabel?: string;
    expanded?: boolean;
    tooltip?: string;
    labelDir?: "auto" | "ltr";
  };
};

export const workStatusRowStates: readonly WorkStatusRowState[] = [
  { id: "wsp-row", width: 280, direction: "ltr", touch: false, props: { icon: "folder", label: "Files changed", value: "12" } },
  { id: "wsp-row-detail", width: 280, direction: "ltr", touch: false, props: { icon: "git-pull-request", iconColor: "var(--status-success)", label: "Pull request", value: "#42", detail: "Checks passed" } },
  { id: "wsp-row-muted", width: 280, direction: "ltr", touch: false, props: { label: "No tasks", muted: true } },
  { id: "wsp-row-button", width: 280, direction: "ltr", touch: false, props: { icon: "folder", label: "Open folder", value: "3", clickable: true, expanded: false } },
  { id: "wsp-row-button-named", width: 280, direction: "ltr", touch: false, props: { label: "Session cost", value: "$0.42", clickable: true, ariaLabel: "Show session cost details" } },
  { id: "wsp-row-tooltip", width: 280, direction: "ltr", touch: false, props: { label: "Tokens", value: "41k", tooltip: "Input and output tokens of this session" } },
  { id: "wsp-row-path", width: 280, direction: "ltr", touch: false, props: { label: "src/components/chat/work-status/WorkStatusPrimitives.tsx", labelDir: "ltr" } },
  { id: "wsp-row-touch", width: 360, direction: "ltr", touch: true, props: { icon: "folder", label: "Files changed", value: "12" } },
  { id: "wsp-row-touch-detail", width: 360, direction: "ltr", touch: true, props: { icon: "git-pull-request", label: "Pull request", value: "#42", detail: "Checks passed", clickable: true } },
  { id: "wsp-row-long", width: 200, direction: "ltr", touch: false, props: { icon: "folder", label: LONG, value: "12", detail: LONG } },
  { id: "wsp-row-uk", width: 280, direction: "ltr", touch: false, props: { icon: "folder", label: "Змінені файли", value: "12", detail: "Перевірки пройдено" } },
  { id: "wsp-row-rtl", width: 280, direction: "rtl", touch: false, props: { icon: "folder", label: "الملفات المعدلة", value: "١٢", detail: "اجتازت الفحوصات" } },
];

export type WorkStatusRowActionState = Frame & { props: { label: string; tone?: "default" | "warning" | "error" | "info"; disabled?: boolean; ariaLabel?: string } };

export const workStatusRowActionStates: readonly WorkStatusRowActionState[] = [
  { id: "wsp-action", width: 280, direction: "ltr", touch: false, props: { label: "Retry" } },
  { id: "wsp-action-warning", width: 280, direction: "ltr", touch: false, props: { label: "Review", tone: "warning" } },
  { id: "wsp-action-error", width: 280, direction: "ltr", touch: false, props: { label: "Fix", tone: "error" } },
  { id: "wsp-action-info", width: 280, direction: "ltr", touch: false, props: { label: "Open", tone: "info", ariaLabel: "Open the pull request" } },
  { id: "wsp-action-disabled", width: 280, direction: "ltr", touch: false, props: { label: "Retry", disabled: true } },
  { id: "wsp-action-touch", width: 360, direction: "ltr", touch: true, props: { label: "Review", tone: "warning" } },
];

export type WorkStatusPillState = Frame & { props: { label: string; color?: string; background?: string } };

export const workStatusPillStates: readonly WorkStatusPillState[] = [
  { id: "wsp-pill", width: 280, direction: "ltr", touch: false, props: { label: "idle" } },
  { id: "wsp-pill-color", width: 280, direction: "ltr", touch: false, props: { label: "running", color: "var(--status-success)", background: "color-mix(in srgb, var(--status-success) 15%, transparent)" } },
  { id: "wsp-pill-touch", width: 360, direction: "ltr", touch: true, props: { label: "idle" } },
];

export type WorkStatusCalloutState = Frame & { props: { text: string } };

export const workStatusCalloutStates: readonly WorkStatusCalloutState[] = [
  { id: "wsp-callout", width: 280, direction: "ltr", touch: false, props: { text: "Context is almost full" } },
  { id: "wsp-callout-touch", width: 360, direction: "ltr", touch: true, props: { text: "Context is almost full" } },
  { id: "wsp-callout-long", width: 200, direction: "ltr", touch: false, props: { text: LONG } },
  { id: "wsp-callout-rtl", width: 280, direction: "rtl", touch: false, props: { text: "السياق ممتلئ تقريبًا" } },
];

export type WorkStatusNoteState = Frame & { props: { text: string; truncate?: boolean; tooltip?: string } };

export const workStatusNoteStates: readonly WorkStatusNoteState[] = [
  { id: "wsp-note", width: 280, direction: "ltr", touch: false, props: { text: "Updated 2 min ago" } },
  { id: "wsp-note-wrap", width: 200, direction: "ltr", touch: false, props: { text: LONG } },
  { id: "wsp-note-truncate", width: 200, direction: "ltr", touch: false, props: { text: LONG, truncate: true } },
  { id: "wsp-note-tooltip", width: 200, direction: "ltr", touch: false, props: { text: LONG, tooltip: "Full note in the tooltip" } },
  { id: "wsp-note-touch", width: 360, direction: "ltr", touch: true, props: { text: "Updated 2 min ago" } },
];
