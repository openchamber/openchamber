import type { FileListEntry, FileSearchResult } from "@/lib/api/types";

export type MobileFilesListing = "listed" | "empty" | "error" | "loading";

export type MobileFilesSurfaceState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  listing: MobileFilesListing;
  closable: boolean;
};

export const MOBILE_FILES_ROOT = "/home/dev/openchamber";
export const MOBILE_FILES_LIST_ERROR = "Permission denied: /home/dev/openchamber";

const entry = (name: string, isDirectory: boolean, size?: number): FileListEntry => ({
  name,
  path: `${MOBILE_FILES_ROOT}/${name}`,
  isDirectory,
  size,
});

export const MOBILE_FILES_ENTRIES: FileListEntry[] = [
  entry("readme.md", false, 2150),
  entry("src", true),
  entry("package.json", false, 812),
  entry("docs", true),
  entry("a-configuration-file-with-a-rather-long-name-for-the-release-pipeline.yaml", false, 5_400_000),
];

export const MOBILE_FILES_SRC_ENTRIES: FileListEntry[] = [
  { name: "main.ts", path: `${MOBILE_FILES_ROOT}/src/main.ts`, isDirectory: false, size: 12_288 },
  { name: "lib", path: `${MOBILE_FILES_ROOT}/src/lib`, isDirectory: true },
];

export const MOBILE_FILES_SEARCHABLE: FileSearchResult[] = [
  { path: `${MOBILE_FILES_ROOT}/readme.md`, score: 1 },
  { path: `${MOBILE_FILES_ROOT}/docs/readme-ru.md`, score: 0.8 },
  { path: `${MOBILE_FILES_ROOT}/src/main.ts`, score: 0.5 },
];

export const mobileFilesSearch = (query: string): FileSearchResult[] =>
  MOBILE_FILES_SEARCHABLE.filter((result) => result.path.toLowerCase().includes(query.toLowerCase()));

export const MOBILE_FILES_NO_DIRECTORY_ID = "mobile-files-surface-no-directory";
export const MOBILE_FILES_PREPARING_ID = "mobile-files-surface-preparing";
export const MOBILE_FILES_TRANSLATED_ID = "mobile-files-surface-arabic";

export const mobileFilesSurfaceStates: readonly MobileFilesSurfaceState[] = [
  { id: "mobile-files-surface-listed", width: 390, height: 380, direction: "ltr", listing: "listed", closable: false },
  { id: "mobile-files-surface-closable", width: 390, height: 380, direction: "ltr", listing: "listed", closable: true },
  { id: "mobile-files-surface-empty", width: 390, height: 240, direction: "ltr", listing: "empty", closable: false },
  { id: "mobile-files-surface-error", width: 390, height: 240, direction: "ltr", listing: "error", closable: false },
  { id: "mobile-files-surface-loading", width: 390, height: 240, direction: "ltr", listing: "loading", closable: false },
  { id: "mobile-files-surface-narrow", width: 240, height: 380, direction: "ltr", listing: "listed", closable: true },
  { id: "mobile-files-surface-rtl", width: 390, height: 380, direction: "rtl", listing: "listed", closable: true },
];
