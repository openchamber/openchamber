export const archiveLabelKey = "sessions.sidebar.bulkActions.archive";
export const deleteLabelKey = "sessions.sidebar.bulkActions.delete";

type State = {
  id: `quick-session-action-${string}`;
  width: number;
  direction: "ltr" | "rtl";
  locale?: "ar";
  props: {
    shortcut?: string;
    shiftHeld?: boolean;
    tooltipOpen?: boolean;
    buttonSizeClass: string;
    iconSizeClass: string;
  };
};

const compact = { buttonSizeClass: "h-4 w-4", iconSizeClass: "h-2.5 w-2.5" };
const timeline = { buttonSizeClass: "h-5 w-5", iconSizeClass: "h-3 w-3" };
const always = { buttonSizeClass: "h-6 w-6", iconSizeClass: "h-3.5 w-3.5" };
const shortcut = "Ctrl+Shift+A";

export const quickSessionActionStates: readonly State[] = [
  { id: "quick-session-action-base", width: 240, direction: "ltr", props: { ...compact, shortcut } },
  { id: "quick-session-action-no-shortcut", width: 240, direction: "ltr", props: timeline },
  { id: "quick-session-action-narrow", width: 112, direction: "ltr", props: always },
  {
    id: "quick-session-action-rtl", width: 160, direction: "rtl", locale: "ar",
    props: { ...always, shortcut: "Ctrl+Alt+Shift+Backspace" },
  },
  { id: "quick-session-action-delete", width: 240, direction: "ltr", props: { ...compact, shortcut, shiftHeld: true } },
  { id: "quick-session-action-open", width: 240, direction: "ltr", props: { ...compact, shortcut, tooltipOpen: true } },
  { id: "quick-session-action-open-no-shortcut", width: 240, direction: "ltr", props: { ...timeline, tooltipOpen: true } },
  {
    id: "quick-session-action-open-delete", width: 240, direction: "ltr",
    props: { ...compact, shortcut, shiftHeld: true, tooltipOpen: true },
  },
];

export function quickSessionActionFixtureStates(selected?: string) {
  const state = quickSessionActionStates.find(({ id }) => id === selected);
  return state ? [state] : quickSessionActionStates.filter(({ props }) => !props.shiftHeld && !props.tooltipOpen);
}
