export type SidebarFilesEntry = { name: string; path: string; isDirectory: boolean };

export type SidebarFilesTreeState = {
  id: string;
  direction: "ltr" | "rtl";
  width: number;
  listing: "ok" | "empty" | "error" | "loading" | "child-error";
  expanded: string[];
  selected: string | null;
  preparing: boolean;
  visible?: boolean;
  locale?: "uk";
  search?: "loading" | "results" | "empty";
  panelDirectory: string;
};

export const SIDEBAR_FILES_ROOT = "/repo";
export const SIDEBAR_FILES_HEIGHT = 420;
export const SIDEBAR_FILES_ERROR = "Permission denied";

const entry = (dir: string, name: string, isDirectory = false): SidebarFilesEntry => ({ name, path: `${dir}/${name}`, isDirectory });

export const sidebarFilesListing: ReadonlyMap<string, SidebarFilesEntry[]> = new Map([
  [SIDEBAR_FILES_ROOT, [
    entry(SIDEBAR_FILES_ROOT, "src", true),
    entry(SIDEBAR_FILES_ROOT, "docs", true),
    entry(SIDEBAR_FILES_ROOT, "node_modules", true),
    entry(SIDEBAR_FILES_ROOT, ".env"),
    entry(SIDEBAR_FILES_ROOT, "README.md"),
    entry(SIDEBAR_FILES_ROOT, "package.json"),
  ]],
  [`${SIDEBAR_FILES_ROOT}/src`, [entry(`${SIDEBAR_FILES_ROOT}/src`, "index.ts"), entry(`${SIDEBAR_FILES_ROOT}/src`, "app.tsx")]],
  [`${SIDEBAR_FILES_ROOT}/docs`, [entry(`${SIDEBAR_FILES_ROOT}/docs`, "guide.md")]],
]);

const TREE: SidebarFilesTreeState = {
  id: "files-tree",
  direction: "ltr",
  width: 300,
  listing: "ok",
  expanded: [`${SIDEBAR_FILES_ROOT}/src`],
  selected: `${SIDEBAR_FILES_ROOT}/src/app.tsx`,
  preparing: false,
  panelDirectory: SIDEBAR_FILES_ROOT,
};

export const sidebarFilesTreeStates: readonly SidebarFilesTreeState[] = [
  TREE,
  { ...TREE, id: "files-collapsed", expanded: [], selected: null },
  { ...TREE, id: "files-empty", listing: "empty", expanded: [], selected: null },
  { ...TREE, id: "files-loading", listing: "loading" },
  { ...TREE, id: "files-child-error", listing: "child-error" },
  { ...TREE, id: "files-error", listing: "error", expanded: [], selected: null },
  { ...TREE, id: "files-narrow", width: 180 },
  { ...TREE, id: "files-rtl", direction: "rtl" },
  { ...TREE, id: "files-uk", locale: "uk", listing: "loading" },
  { ...TREE, id: "files-name-loading", search: "loading" },
  { ...TREE, id: "files-name-results", search: "results" },
  { ...TREE, id: "files-name-empty", search: "empty" },
  { ...TREE, id: "files-hidden", visible: false },
  { ...TREE, id: "files-preparing", preparing: true },
];

export const sidebarFilesStateOf = (id: string | null | undefined): SidebarFilesTreeState => (
  sidebarFilesTreeStates.find((state) => state.id === id) ?? TREE
);

export const sidebarFilesEntriesOf = (state: SidebarFilesTreeState, path: string): SidebarFilesEntry[] => {
  if (state.listing === "empty") return [];
  return sidebarFilesListing.get(path) ?? [];
};

export const sidebarFilesRowIds = (state: SidebarFilesTreeState): string[] => {
  if (state.listing !== "ok" || state.preparing || state.visible === false) return [];
  const rows: string[] = [];
  const walk = (dir: string) => {
    const entries = (sidebarFilesListing.get(dir) ?? [])
      .filter((item) => !item.name.startsWith(".") && item.name !== "node_modules")
      .sort((a, b) => (a.isDirectory === b.isDirectory ? a.name.localeCompare(b.name) : a.isDirectory ? -1 : 1));
    for (const item of entries) {
      rows.push(item.path);
      if (item.isDirectory && state.expanded.includes(item.path)) walk(item.path);
    }
  };
  walk(SIDEBAR_FILES_ROOT);
  return rows.map((relative) => `${state.id}-row-${relative}`);
};

export const SIDEBAR_FILES_SPACE = "/spaces/a1b2c3d4e5f6/repo";
export const SIDEBAR_FILES_SPACE_FILE = `${SIDEBAR_FILES_SPACE}/logo.png`;

export const SIDEBAR_FILES_QUERY = "readme";
export const sidebarFilesSearchHit = { name: "README.md", path: `${SIDEBAR_FILES_ROOT}/README.md`, relativePath: "README.md", extension: "md" };
