import type { FileContentMatch } from "./file-content-search";

export const searchDirectory = "/repo";
export const searchQuery = "needle";
export const searchMatches: FileContentMatch[] = [
  { path: "/repo/src/a.ts", relativePath: "src/a.ts", line: 3, column: 1, text: "needle = true;", ranges: [[0, 6]], cutStart: false },
  { path: "/repo/src/a.ts", relativePath: "src/a.ts", line: 7, column: 4, text: "if (needle) return;", ranges: [[4, 10]], cutStart: true },
  { path: "/repo/b.ts", relativePath: "b.ts", line: 12, column: 1, text: "needle();", ranges: [[0, 6]], cutStart: false },
];
