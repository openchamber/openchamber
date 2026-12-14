import type { FileTreeSearchMode } from "./file-tree-search-field";

export const fileTreeSearchFieldLocale = "uk";

type FieldState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  canSearchContents: boolean;
  searchMode: FileTreeSearchMode;
  regexSearch: boolean;
  searchQuery: string;
};

function state(name: string, overrides: Partial<Omit<FieldState, "id">> = {}): FieldState {
  return {
    id: `file-tree-search-field-${name}`,
    width: 320,
    direction: "ltr",
    canSearchContents: true,
    searchMode: "names",
    regexSearch: false,
    searchQuery: "",
    ...overrides,
  };
}

export const fileTreeSearchFieldStates = [
  state("names-only", { canSearchContents: false }),
  state("names-only-query", { canSearchContents: false, searchQuery: "README" }),
  state("names"),
  state("names-query", { searchQuery: "Button" }),
  state("spaces", { searchQuery: "   " }),
  state("contents", { searchMode: "contents" }),
  state("contents-query", { searchMode: "contents", searchQuery: "обробник" }),
  state("regex", { searchMode: "contents", regexSearch: true, searchQuery: "^export\\s+.*" }),
  state("narrow", { width: 160, searchQuery: "дуже-довга-назва-налаштувань-дерева-файлів.tsx" }),
  state("rtl", { direction: "rtl", searchMode: "contents", regexSearch: true, searchQuery: "اختبار البحث في الملفات" }),
] as const;
