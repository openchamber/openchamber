export type GitEmptyStateState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { onOpenStashes?: () => void };
};

export const gitEmptyStateLocale = "ar";

const withStashes = { onOpenStashes: () => undefined };

export const gitEmptyStateStates: readonly GitEmptyStateState[] = [
  { id: "git-empty-state-base", width: 320, direction: "ltr", props: withStashes },
  { id: "git-empty-state-narrow", width: 132, direction: "ltr", props: {} },
  { id: "git-empty-state-rtl", width: 320, direction: "rtl", props: withStashes },
];
