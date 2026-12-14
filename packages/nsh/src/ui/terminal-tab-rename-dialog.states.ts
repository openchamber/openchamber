export const TERMINAL_RENAME_UNIT = "terminal-tab-rename-dialog";

export type TerminalTabRenameDialogState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  props: { currentLabel: string | null; bottomSheet?: boolean };
};

const desktop = { width: 1280, height: 800, direction: "ltr", locale: "en" } as const;

export const terminalTabRenameDialogStates: readonly TerminalTabRenameDialogState[] = [
  { ...desktop, id: `${TERMINAL_RENAME_UNIT}-base`, props: { currentLabel: "Build" } },
  { ...desktop, id: `${TERMINAL_RENAME_UNIT}-closed`, props: { currentLabel: null } },
  { ...desktop, id: `${TERMINAL_RENAME_UNIT}-empty`, props: { currentLabel: "" } },
  { ...desktop, id: `${TERMINAL_RENAME_UNIT}-whitespace`, props: { currentLabel: "   " } },
  { ...desktop, id: `${TERMINAL_RENAME_UNIT}-padded`, props: { currentLabel: "  Build  " } },
  { ...desktop, id: `${TERMINAL_RENAME_UNIT}-narrow`, width: 360, height: 640, props: { currentLabel: "Build and verify the release locally before preparing a deployment" } },
  { ...desktop, id: `${TERMINAL_RENAME_UNIT}-rtl`, direction: "rtl", locale: "ar", props: { currentLabel: "بناء الإصدار والتحقق منه قبل نشره في بيئة الاختبار" } },
  { ...desktop, id: `${TERMINAL_RENAME_UNIT}-sheet`, width: 390, height: 844, props: { currentLabel: "Build", bottomSheet: true } },
];

export function terminalRenameState(id?: string | null) {
  return terminalTabRenameDialogStates.find((state) => state.id === id) ?? terminalTabRenameDialogStates[0];
}

export function terminalRenameOpeningLabel(state: TerminalTabRenameDialogState) {
  return state.props.currentLabel ?? "Build";
}
