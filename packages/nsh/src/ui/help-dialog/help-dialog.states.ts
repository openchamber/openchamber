export const HELP_FRAME = { width: 1280, height: 800 };

export const helpTestIds = {
  popup: "help-popup",
  title: "help-title",
  description: "help-description",
  tips: "help-tips",
  column: (at: number) => `help-column-${at}`,
  tip: (at: number) => `help-tip-${at}`,
  section: (at: number) => `help-section-${at}`,
  sectionTitle: (at: number) => `help-section-${at}-title`,
  row: (at: number) => `help-row-${at}`,
  label: (at: number) => `help-row-${at}-label`,
  key: (row: number, at: number) => `help-row-${row}-key-${at}`,
};
