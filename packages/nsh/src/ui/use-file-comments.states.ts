export type UseFileCommentsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    path: string | null;
    content: string;
    loading: boolean;
    selection?: { start: number; end: number };
    text?: string;
  };
};

const CONTENT = ["import { View } from \"nsh\";", "", "export function Row() {", "  return <View />;", "}", ""].join("\n");

export const useFileCommentsStates: readonly UseFileCommentsState[] = [
  { id: "use-file-comments-base", width: 320, direction: "ltr", props: { path: "src/ui/row.tsx", content: CONTENT, loading: false } },
  { id: "use-file-comments-no-file", width: 320, direction: "ltr", props: { path: null, content: "", loading: false } },
  { id: "use-file-comments-loading", width: 320, direction: "ltr", props: { path: "src/ui/row.tsx", content: "", loading: true } },
  { id: "use-file-comments-long-path", width: 320, direction: "ltr", props: { path: "packages/nsh/src/ui/a/path/that/runs/long/enough/to/wrap/in/a/narrow/frame/row.tsx", content: CONTENT, loading: false } },
  { id: "use-file-comments-narrow", width: 160, direction: "ltr", props: { path: "src/ui/row.tsx", content: CONTENT, loading: false } },
  { id: "use-file-comments-selected", width: 320, direction: "ltr", props: { path: "src/ui/row.tsx", content: CONTENT, loading: false, selection: { start: 2, end: 4 } } },
  { id: "use-file-comments-typed", width: 320, direction: "ltr", props: { path: "src/ui/row.tsx", content: CONTENT, loading: false, selection: { start: 3, end: 3 }, text: "Ця функція повертає порожній View, а мала б рядок" } },
  { id: "use-file-comments-rtl", width: 320, direction: "rtl", props: { path: "src/ui/row.tsx", content: CONTENT, loading: false } },
];
