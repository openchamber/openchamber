export type GitignoredToggleButtonState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  props: {
    className?: string;
    iconClassName?: string;
    showGitignored: boolean;
  };
};

export const gitignoredToggleButtonStates: readonly GitignoredToggleButtonState[] = [
  { id: "gitignored-toggle-button-base", width: 320, direction: "ltr", locale: "en", props: { showGitignored: false } },
  { id: "gitignored-toggle-button-on", width: 320, direction: "ltr", locale: "en", props: { showGitignored: true } },
  { id: "gitignored-toggle-button-narrow", width: 160, direction: "ltr", locale: "en", props: { showGitignored: false } },
  { id: "gitignored-toggle-button-rtl", width: 320, direction: "rtl", locale: "ar", props: { showGitignored: false } },
  {
    id: "gitignored-toggle-button-files-toolbar",
    width: 320,
    direction: "ltr",
    locale: "en",
    props: { showGitignored: false, className: "size-8", iconClassName: "size-4" },
  },
];

export function gitignoredToggleButtonState(id: string | undefined) {
  return gitignoredToggleButtonStates.find((state) => state.id === id) ?? gitignoredToggleButtonStates[0];
}
