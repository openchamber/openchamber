export type FixtureChoice = { id: string; label: string };

type PickerState = {
  id: string;
  width?: number;
  direction?: "rtl";
  status?: "loading" | "error" | "empty" | "many";
  open?: boolean;
  busy?: boolean;
  disabled?: boolean;
  single?: boolean;
  sheet?: boolean;
  concurrentSelection?: boolean;
};

export const choicePickerID = (part: string) => `source-board-choice-picker-${part}`;
export const choicePickerError = "The repository connection timed out.";

const rows: FixtureChoice[] = [
  { id: "build", label: "Build" },
  { id: "design", label: "Design" },
  { id: "release", label: "Release" },
];

export const choicePickerSelected = ["build", "archived"] as const;
export const choicePickerSelectedChoices: FixtureChoice[] = [
  { id: "build", label: "Old build label" },
  { id: "archived", label: "Archived" },
];

export function choicePickerRows(state: PickerState): FixtureChoice[] {
  if (state.status === "empty") return [];
  if (state.status === "many") return Array.from({ length: 20 }, (_, index) => ({
    id: `label-${index + 1}`,
    label: `Label ${index + 1}`,
  }));
  if (state.direction === "rtl") {
    return [
      { id: "build", label: "البناء" },
      { id: "design", label: "مراجعة التصميم الجديدة قبل الإصدار التالي للمشروع" },
    ];
  }
  if (state.width !== undefined) {
    return [{ id: "build", label: "Review the accessibility and localization changes before the next scheduled release" }, rows[1]];
  }
  return rows;
}

export function choicePickerSelection(state: PickerState) {
  if (state.status === "empty" || state.status === "many") return { selected: [], selectedChoices: [] };
  if (state.single || state.direction || state.width) return { selected: ["build"], selectedChoices: [] };
  return { selected: choicePickerSelected, selectedChoices: choicePickerSelectedChoices };
}

export function choicePickerStrings(state: PickerState, translate: (
  key: "sourceBoard.labels.edit" | "sourceBoard.labels.search" | "sourceBoard.labels.empty",
) => string) {
  return state.direction === "rtl"
    ? { ariaLabel: "تعديل التسميات", searchPlaceholder: "البحث في التسميات", emptyText: "لم يُعثر على تسميات" }
    : {
        ariaLabel: translate("sourceBoard.labels.edit"),
        searchPlaceholder: translate("sourceBoard.labels.search"),
        emptyText: translate("sourceBoard.labels.empty"),
      };
}

export const choicePickerGallery: readonly PickerState[] = [
  { id: choicePickerID("base") },
  { id: choicePickerID("busy"), busy: true },
  { id: choicePickerID("disabled"), disabled: true },
  { id: choicePickerID("loading"), status: "loading" },
  { id: choicePickerID("error"), status: "error" },
  { id: choicePickerID("empty"), status: "empty" },
  { id: choicePickerID("single"), single: true },
  { id: choicePickerID("narrow"), width: 160 },
  { id: choicePickerID("rtl"), direction: "rtl" },
  { id: choicePickerID("scroll"), status: "many" },
  { id: choicePickerID("concurrent"), concurrentSelection: true },
  { id: choicePickerID("sheet"), sheet: true },
  { id: choicePickerID("sheet-single"), sheet: true, single: true },
  { id: choicePickerID("sheet-loading"), sheet: true, status: "loading" },
  { id: choicePickerID("sheet-error"), sheet: true, status: "error" },
  { id: choicePickerID("sheet-empty"), sheet: true, status: "empty" },
  { id: choicePickerID("sheet-disabled"), sheet: true, disabled: true },
  { id: choicePickerID("sheet-busy"), sheet: true, busy: true },
  { id: choicePickerID("ready"), open: true },
];

export const sourceBoardChoicePickerStates: readonly PickerState[] = [
  ...choicePickerGallery,
  ...choicePickerGallery.filter(state => !state.busy && !state.disabled && !state.open && (
    state.sheet || state.single || state.status || state.width || state.direction
  )).map(state => ({ ...state, id: `${state.id}-open`, open: true })),
];
