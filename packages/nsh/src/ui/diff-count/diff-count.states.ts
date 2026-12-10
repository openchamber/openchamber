export type DiffCountState = {
  id: string;
  added: number;
  removed: number;
  hideZero?: boolean;
  typography?: "inherit" | "meta" | "micro";
};

export const diffCountStates: DiffCountState[] = [
  { id: "diff-both", added: 12, removed: 3 },
  { id: "diff-meta", added: 148, removed: 1024, typography: "meta" },
  { id: "diff-micro", added: 7, removed: 0, typography: "micro" },
  { id: "diff-zeros", added: 0, removed: 0 },
  { id: "diff-hide-removed", added: 42, removed: 0, hideZero: true, typography: "meta" },
  { id: "diff-hide-added", added: 0, removed: 9, hideZero: true, typography: "meta" },
];

export const diffCountHiddenState: DiffCountState = { id: "diff-hide-both", added: 0, removed: 0, hideZero: true };
