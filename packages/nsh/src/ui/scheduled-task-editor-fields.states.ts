const prefix = "scheduled-task-editor-fields";

type Frame = { id: string; width: number; direction: "ltr" | "rtl" };

type LabelState = Frame & {
  labelKey: "sessions.scheduledTasks.editor.check.label" | "sessions.scheduledTasks.editor.check.hint";
  locale?: "ar";
  required?: boolean;
};

export const scheduledTaskFieldLabelStates: readonly LabelState[] = [
  { id: `${prefix}-label`, width: 460, direction: "ltr", labelKey: "sessions.scheduledTasks.editor.check.label" },
  { id: `${prefix}-required`, width: 460, direction: "ltr", labelKey: "sessions.scheduledTasks.editor.check.label", required: true },
  { id: `${prefix}-label-rtl`, width: 300, direction: "rtl", labelKey: "sessions.scheduledTasks.editor.check.hint", locale: "ar" },
];

export const scheduledTaskCheckFieldStates: readonly (Frame & { value: string })[] = [
  { id: `${prefix}-empty`, width: 460, direction: "ltr", value: "" },
  { id: `${prefix}-filled`, width: 460, direction: "ltr", value: "git status --porcelain" },
  { id: `${prefix}-narrow`, width: 270, direction: "ltr", value: "" },
  {
    id: `${prefix}-rtl`,
    width: 460,
    direction: "rtl",
    value: "# التحقق قبل التشغيل\nprintf '%s\\n' ready\n# Only the first two lines fit before scrolling.\nexit 0",
  },
];
