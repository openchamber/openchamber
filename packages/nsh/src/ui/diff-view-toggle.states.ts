import type { DiffViewToggleProps } from "./diff-view-toggle";

export const diffViewToggleLocale = "pt-BR";

export type DiffViewToggleState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Pick<DiffViewToggleProps, "mode" | "className" | "iconClassName">;
};

export const diffViewToggleStates: readonly DiffViewToggleState[] = [
  { id: "diff-view-toggle-base", width: 320, direction: "ltr", props: { mode: "side-by-side" } },
  { id: "diff-view-toggle-unified", width: 320, direction: "ltr", props: { mode: "unified" } },
  { id: "diff-view-toggle-narrow", width: 96, direction: "ltr", props: { mode: "unified" } },
  {
    id: "diff-view-toggle-rtl", width: 320, direction: "rtl",
    props: { mode: "side-by-side", className: "me-8 shrink-0", iconClassName: "size-4" },
  },
];
