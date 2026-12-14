import type { FileContentSearchMatch } from "@/lib/api/types";

export type FileContentMatchSummaryState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { match: FileContentSearchMatch };
};

const base: FileContentSearchMatch = {
  path: "/workspace/src/search.ts",
  relativePath: "src/search.ts",
  line: 42,
  column: 8,
  text: "return needle + needle;",
  ranges: [[7, 13], [16, 22]],
  cutStart: false,
};

function state(
  name: string,
  match: Partial<FileContentSearchMatch> = {},
  width = 320,
  direction: "ltr" | "rtl" = "ltr",
): FileContentMatchSummaryState {
  return { id: `file-content-match-summary-${name}`, width, direction, props: { match: { ...base, ...match } } };
}

export const fileContentMatchSummaryStates: readonly FileContentMatchSummaryState[] = [
  state("base"),
  state("root-file", {
    path: "/workspace/README.md",
    relativePath: "README.md",
    line: 1,
    column: 1,
    text: "# Project documentation",
    ranges: [],
  }),
  state("cut-start", {
    line: 12004,
    column: 736,
    text: "cache.get(key) ?? fallback;",
    ranges: [[18, 26]],
    cutStart: true,
  }),
  state("empty-preview", { text: "", ranges: [], line: 3, column: 1 }),
  state("narrow", {
    path: "/workspace/.config/project/localization/strings.json",
    relativePath: ".config/project/localization/strings.json",
    text: 'const titre = "Bienvenue dans la documentation du projet";',
    ranges: [[15, 24]],
  }, 184),
  state("long-basename", {
    path: "/workspace/content-search-regression-fixtures-for-large-workspaces.ts",
    relativePath: "content-search-regression-fixtures-for-large-workspaces.ts",
    line: 12345,
    column: 1,
    text: "export const entries = []",
    ranges: [[13, 20]],
  }, 184),
  state("rtl", {
    path: "/workspace/.config/locale/رسائل.ts",
    relativePath: ".config/locale/رسائل.ts",
    text: 'const title = "مرحبا بالعالم";',
    ranges: [[15, 20]],
    line: 5012,
    column: 16,
  }, 320, "rtl"),
];
