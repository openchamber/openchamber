export type RowMarkTooltipLabelKey =
  | "sessions.sidebar.session.status.permissionRequired"
  | "sessions.sidebar.session.status.questionPending"
  | "sessions.sidebar.session.status.permissionRequiredOpen";

export type RowMarkTooltipState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale: "en" | "de" | "ar";
  labelKey: RowMarkTooltipLabelKey;
  icon: "shield" | "question";
  tone: string;
};

const state = (id: string, extra: Partial<RowMarkTooltipState> = {}): RowMarkTooltipState => ({
  id,
  width: 360,
  direction: "ltr",
  locale: "en",
  labelKey: "sessions.sidebar.session.status.permissionRequired",
  icon: "shield",
  tone: "text-status-warning",
  ...extra,
});

export const rowMarkTooltipStates: readonly RowMarkTooltipState[] = [
  state("row-mark-tooltip-base"),
  state("row-mark-tooltip-question", { labelKey: "sessions.sidebar.session.status.questionPending", icon: "question" }),
  state("row-mark-tooltip-long", { labelKey: "sessions.sidebar.session.status.permissionRequiredOpen" }),
  state("row-mark-tooltip-narrow", { width: 120, labelKey: "sessions.sidebar.session.status.permissionRequiredOpen" }),
  state("row-mark-tooltip-translated", { locale: "de", labelKey: "sessions.sidebar.session.status.permissionRequiredOpen" }),
  state("row-mark-tooltip-rtl", { direction: "rtl", locale: "ar" }),
];

export function rowMarkTooltipState(id?: string): RowMarkTooltipState {
  return rowMarkTooltipStates.find((entry) => entry.id === id) ?? rowMarkTooltipStates[0];
}
