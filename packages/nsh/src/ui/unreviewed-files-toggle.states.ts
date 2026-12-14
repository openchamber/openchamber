export type UnreviewedFilesToggleState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    enabled: boolean;
    compact?: boolean;
  };
};

export const unreviewedFilesToggleStates: readonly UnreviewedFilesToggleState[] = [
  { id: "unreviewed-files-toggle-base", width: 320, direction: "ltr", props: {"enabled":false,"compact":false} },
  { id: "unreviewed-files-toggle-enabled", width: 320, direction: "ltr", props: {"enabled":true,"compact":false} },
  { id: "unreviewed-files-toggle-compact", width: 320, direction: "ltr", props: {"enabled":false,"compact":true} },
  { id: "unreviewed-files-toggle-narrow", width: 160, direction: "ltr", props: {"enabled":false,"compact":false} },
  { id: "unreviewed-files-toggle-rtl", width: 320, direction: "rtl", props: {"enabled":false,"compact":false} },
];
