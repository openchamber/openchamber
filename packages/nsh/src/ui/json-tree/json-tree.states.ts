export type JsonTreeState = {
  id: string;
  json: string;
  format?: "json" | "jsonc";
  initiallyExpandedDepth?: number;
  height?: number;
};

const sample = {
  name: "openchamber",
  version: 3,
  private: true,
  homepage: null,
  description: "A desktop and web interface for OpenCode agents, sessions and their tools",
  tags: ["ui", "agent", "desktop", "web"],
  ports: [4096, 4097],
  scripts: {
    dev: "vite",
    build: { target: "es2022", minify: true },
    empty: {},
    matrix: [1, 2, 3],
    many: [1, 2, 3, 4, 5],
  },
  list: [],
};

const deep = { a: { b: { c: { d: { e: { f: { g: 1 } } } } } } };

export const jsonTreeStates: JsonTreeState[] = [
  { id: "json-sample", json: JSON.stringify(sample, null, 2), height: 664 },
  { id: "json-deep", json: JSON.stringify(deep), initiallyExpandedDepth: 10, height: 432 },
  {
    id: "json-jsonc",
    json: '{\n  // comment\n  "enabled": true, /* block */\n  "items": [1,],\n}',
    format: "jsonc",
    height: 200,
  },
  { id: "json-empty", json: "   " },
];

export const JSON_TREE_LABELS = {
  expandAll: "Expand All",
  collapseAll: "Collapse All",
  invalidTitle: "Invalid JSON",
  invalid: "Invalid JSON",
  empty: "Empty JSON content",
};
