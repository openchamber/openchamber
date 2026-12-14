import type { FileNode } from "@/components/views/files/view/fileViewTypes";
import type { GitStatus } from "@/lib/api/types";

export const TREE_ROOT = "/repo";

export const TREE_CHILDREN = {
  "/repo": [
    { name: "docs", path: "/repo/docs", type: "directory" },
    { name: "src", path: "/repo/src", type: "directory" },
    { name: "README.md", path: "/repo/README.md", type: "file", extension: "md" },
  ],
  "/repo/src": [
    { name: "lib", path: "/repo/src/lib", type: "directory" },
    { name: "app.ts", path: "/repo/src/app.ts", type: "file", extension: "ts" },
    { name: "cache.ts", path: "/repo/src/cache.ts", type: "file", extension: "ts" },
  ],
} satisfies Record<string, FileNode[]>;

export const TREE_ERRORS = { "/repo/docs": "Permission denied while reading the folder" } satisfies Record<string, string>;

export const TREE_EXPANDED = ["/repo/src", "/repo/docs"];

export const TREE_OPEN = ["/repo/src/app.ts"];

export const TREE_STATUS: GitStatus = {
  current: "main",
  tracking: null,
  ahead: 0,
  behind: 0,
  isClean: false,
  files: [
    { path: "src/cache.ts", index: " ", working_dir: "M" },
    { path: "src/new.ts", index: "A", working_dir: " " },
  ],
};

export const TREE_FRAME = { width: 320, height: 360 };
