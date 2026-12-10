
type JsonValue = null | string | number | boolean | JsonValue[] | { [key: string]: JsonValue };
type JsonTreeNodeType = "object" | "array" | "string" | "number" | "boolean" | "null";

export interface JsonTreeNode {
  id: string;
  key: string;
  value: JsonValue;
  type: JsonTreeNodeType;
  depth: number;
  children?: JsonTreeNode[];
  path: string[];
  isExpandable: boolean;
  childCount?: number;
}

export type FlatJsonNode =
  | { kind: "node"; key: string; node: JsonTreeNode; isExpanded: boolean }
  | { kind: "close"; key: string; node: JsonTreeNode };

export interface JsonTreeOptions {
  maxDepth?: number;
  maxNodes?: number;
  initiallyExpandedDepth?: number;
}

const DEFAULT_OPTIONS: Required<JsonTreeOptions> = {
  maxDepth: 50,
  maxNodes: 100_000,
  initiallyExpandedDepth: 2,
};

function getType(value: JsonValue): JsonTreeNodeType {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (value instanceof Object) return "object";
  if (value === true || value === false) return "boolean";
  return value.constructor === String ? "string" : "number";
}

function getNodePath(pathSegments: string[]): string {
  if (pathSegments.length === 0) return "root";
  let result = "root";
  for (const segment of pathSegments) {
    if (/^\d+$/.test(segment)) {
      result += `[${segment}]`;
    } else {
      result += `.${segment}`;
    }
  }
  return result;
}

let nodeCount = 0;

function buildTreeNode(
  value: JsonValue,
  key: string,
  path: string[],
  depth: number,
  options: Required<JsonTreeOptions>,
): JsonTreeNode | null {
  if (nodeCount >= options.maxNodes) return null;
  nodeCount++;

  const type = getType(value);
  const id = getNodePath(path);
  const isExpandable = type === "object" || type === "array";

  const node: JsonTreeNode = {
    id,
    key,
    value,
    type,
    depth,
    path,
    isExpandable,
  };

  if (value instanceof Object) {
    node.childCount = Array.isArray(value) ? value.length : Object.keys(value).length;
    if (depth >= options.maxDepth) return node;
    node.children = [];
    for (const [childKey, childValue] of Object.entries<JsonValue>(value)) {
      if (nodeCount >= options.maxNodes) break;
      const childPath = [...path, childKey];
      const child = buildTreeNode(childValue, childKey, childPath, depth + 1, options);
      if (child) node.children.push(child);
    }
  }

  return node;
}

export function parseJsonToTree(text: string, options?: JsonTreeOptions): JsonTreeNode | null {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  nodeCount = 0;

  try {
    const trimmed = text.trim();
    if (!trimmed) return null;
    const parsed = JSON.parse(trimmed);
    return buildTreeNode(parsed, "root", [], 0, opts);
  } catch {
    return null;
  }
}

export function flattenTree(root: JsonTreeNode | null, collapsedPaths: Set<string>): FlatJsonNode[] {
  if (!root) return [];

  const result: FlatJsonNode[] = [];

  function walk(node: JsonTreeNode) {
    const isExpanded = !collapsedPaths.has(node.id);
    result.push({ kind: "node", key: node.id, node, isExpanded });

    if (isExpanded && node.children && node.children.length > 0) {
      for (const child of node.children) {
        walk(child);
      }
      result.push({ kind: "close", key: `close:${node.id}`, node });
    }
  }

  walk(root);
  return result;
}

export function getAllExpandableIds(root: JsonTreeNode | null): string[] {
  if (!root) return [];
  const ids: string[] = [];

  function walk(node: JsonTreeNode) {
    if (node.isExpandable) {
      ids.push(node.id);
      if (node.children) {
        for (const child of node.children) {
          walk(child);
        }
      }
    }
  }

  walk(root);
  return ids;
}

export function getExpandableIdsAboveDepth(root: JsonTreeNode | null, maxDepth: number): string[] {
  if (!root) return [];
  const ids: string[] = [];

  function walk(node: JsonTreeNode) {
    if (node.isExpandable && node.depth >= maxDepth) {
      ids.push(node.id);
    }
    if (node.children) {
      for (const child of node.children) {
        walk(child);
      }
    }
  }

  walk(root);
  return ids;
}

