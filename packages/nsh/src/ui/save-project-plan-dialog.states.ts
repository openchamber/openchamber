export const SAVE_PROJECT_PLAN_DIALOG = "save-project-plan-dialog";

export type SaveProjectPlanDialogState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  props: {
    open: boolean;
    initialTitle: string;
    sourceText: string;
    saving?: boolean;
  };
};

const base: SaveProjectPlanDialogState = {
  id: `${SAVE_PROJECT_PLAN_DIALOG}-open`,
  width: 1280,
  direction: "ltr",
  locale: "en",
  props: {
    open: true,
    initialTitle: "Implementation plan",
    sourceText: "Review the current behavior before making changes.",
  },
};

export const saveProjectPlanDialogStates: readonly SaveProjectPlanDialogState[] = [
  base,
  { ...base, id: `${SAVE_PROJECT_PLAN_DIALOG}-closed`, props: { ...base.props, open: false } },
  { ...base, id: `${SAVE_PROJECT_PLAN_DIALOG}-saving`, props: { ...base.props, saving: true } },
  { ...base, id: `${SAVE_PROJECT_PLAN_DIALOG}-empty-title`, props: { ...base.props, initialTitle: "" } },
  { ...base, id: `${SAVE_PROJECT_PLAN_DIALOG}-blank-title`, props: { ...base.props, initialTitle: "   " } },
  { ...base, id: `${SAVE_PROJECT_PLAN_DIALOG}-empty-preview`, props: { ...base.props, sourceText: "" } },
  {
    ...base,
    id: `${SAVE_PROJECT_PLAN_DIALOG}-narrow`,
    width: 390,
    props: { ...base.props, initialTitle: "Implementation plan for editing and saving project plans across workspaces" },
  },
  {
    ...base,
    id: `${SAVE_PROJECT_PLAN_DIALOG}-long-preview`,
    props: {
      ...base.props,
      sourceText: `${"Review the current behavior, record the result, and list the changes the project still needs. ".repeat(18)}Save the final plan.`,
    },
  },
  {
    ...base,
    id: `${SAVE_PROJECT_PLAN_DIALOG}-rtl`,
    direction: "rtl",
    locale: "ar",
    props: {
      ...base.props,
      initialTitle: "خطة تنفيذ العمل ومراجعة طريقة حفظ الملفات داخل المشروع",
      sourceText: "راجع طريقة العمل الحالية قبل إجراء التغييرات. ثم احفظ الخطة في المشروع.",
    },
  },
];

export function saveProjectPlanDialogState(id: string | undefined): SaveProjectPlanDialogState {
  return saveProjectPlanDialogStates.find((state) => state.id === id) ?? base;
}
