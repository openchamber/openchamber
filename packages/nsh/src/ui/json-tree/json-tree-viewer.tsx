import { computed, List, signal, Text, untracked, View } from "nsh";

import { Icon } from "../icon";
import { OverlayScroll } from "../overlay-scrollbar/overlay-scrollbar";
import { flattenTree, getAllExpandableIds, getExpandableIdsAboveDepth, parseJsonToTree } from "@/lib/jsonTreeUtils";
import type { FlatJsonNode, JsonTreeNode } from "@/lib/jsonTreeUtils";

export type JsonTreeViewerHandle = {
  expandAll: () => void;
  collapseAll: () => void;
};

export type JsonTreeViewerProps = {
  data: unknown;
  class?: string;
  initiallyExpandedDepth?: number;
  fitContent?: boolean;
  onCopyPath?: (path: string) => void;
  handle?: (handle: JsonTreeViewerHandle) => void;
  testID?: string;
};

const FILE_TREE_INDENT = 12;
const FILE_TREE_BASE_PADDING = 8;

const KEY_COLORS = ["text-syntax-key", "text-json-key-1", "text-json-key-2", "text-json-key-3", "text-json-key-4", "text-json-key-5"];

function keyColor(depth: number): string {
  return KEY_COLORS[depth % KEY_COLORS.length];
}

function valueColor(node: JsonTreeNode): string {
  switch (node.type) {
    case "string":
      return "text-syntax-string";
    case "number":
      return "text-syntax-number";
    case "boolean":
      return "text-syntax-keyword";
    case "null":
      return "text-syntax-comment";
    default:
      return "text-surface-foreground";
  }
}

function formatValuePreview(node: JsonTreeNode): string {
  switch (node.type) {
    case "string": {
      const text = String(node.value);
      return text.length > 60 ? `"${text.slice(0, 57)}..."` : `"${text}"`;
    }
    case "number":
    case "boolean":
      return String(node.value);
    case "null":
      return "null";
    case "object":
      return `{${node.childCount ?? 0} ${node.childCount === 1 ? "item" : "items"}}`;
    case "array":
      return `[${node.childCount ?? 0}]`;
    default:
      return String(node.value);
  }
}

function collapsedPreview(node: JsonTreeNode): string {
  if (node.type === "object") {
    const keys = node.children?.map((child) => child.key).slice(0, 3) ?? [];
    const suffix = (node.childCount ?? 0) > 3 ? ", ..." : "";
    return `{ ${keys.map((key) => `"${key}": ...`).join(", ")}${suffix} }`;
  }
  if (node.type === "array") {
    const count = node.childCount ?? 0;
    if (count <= 3) return `[${node.children?.map((child) => formatValuePreview(child)).join(", ") ?? ""}]`;
    return `[${count} items]`;
  }
  return formatValuePreview(node);
}

function rowValue(row: FlatJsonNode) {
  const node = row.node;
  if (row.kind === "close") return { text: node.type === "object" ? "}" : "]", class: "text-syntax-foreground" };
  if (!node.isExpandable) return { text: formatValuePreview(node), class: valueColor(node) };
  const brackets = node.type === "object" ? "{}" : "[]";
  const collapsible = (node.children?.length ?? 0) > 0;
  if (!collapsible) {
    if (node.childCount === 0) return { text: brackets, class: "text-syntax-foreground" };
    return { text: formatValuePreview(node), class: "text-muted-foreground" };
  }
  if (row.isExpanded) return { text: brackets[0], class: "text-syntax-foreground" };
  return { text: collapsedPreview(node), class: "text-muted-foreground" };
}

function Row(props: {
  row: FlatJsonNode;
  index: number;
  testID?: string;
  onToggle: (id: string) => void;
  onCopyPath?: (path: string) => void;
}) {
  const node = () => props.row.node;
  const expanded = () => props.row.kind === "node" && props.row.isExpanded;
  const collapsible = () => props.row.kind === "node" && (node().children?.length ?? 0) > 0;
  const showKey = () => props.row.kind === "node" && node().key !== "root";
  const partID = (part: string) => (props.testID ? `${props.testID}-${part}-${props.index}` : undefined);
  const value = () => rowValue(props.row);
  return (
    <View
      testID={partID("row")}
      class="relative h-6 flex-row items-center rounded-[4px] py-0.5 pe-2 font-mono text-[12px] leading-[20px] whitespace-nowrap"
      style={{ paddingStart: FILE_TREE_BASE_PADDING + node().depth * FILE_TREE_INDENT }}
      onContextMenu={() => props.onCopyPath?.(node().id)}
    >
      {Array.from({ length: node().depth }, (_, level) => (
        <View
          class="pointer-events-none absolute inset-y-0 w-px bg-oc-edge"
          style={{ start: FILE_TREE_BASE_PADDING + level * FILE_TREE_INDENT + 7 }}
        />
      ))}
      {collapsible() ? (
        <View
          testID={partID("toggle")}
          role="button"
          accessibilityState={{ expanded: expanded() }}
          hitSlop={{ top: 2, bottom: 2, left: 8, right: 4 }}
          onPress={() => props.onToggle(node().id)}
          class="relative me-1 w-3.5 shrink-0 items-center justify-center self-stretch rounded-[4px] hover:bg-interactive-hover"
        >
          <Icon name="arrow-right-s" class={`size-3.5 text-muted-foreground ${expanded() ? "rotate-90" : ""} transition-transform`} />
        </View>
      ) : (
        <View class="me-1 w-3.5 shrink-0" />
      )}
      {showKey() ? (
        <>
          <Text testID={partID("key")} class={`me-1 font-semibold ${keyColor(node().depth)}`}>
            {/^\d+$/.test(node().key) ? node().key : `"${node().key}"`}
          </Text>
          <Text testID={partID("colon")} class="me-1 text-syntax-foreground">
            :
          </Text>
        </>
      ) : null}
      <Text testID={partID("value")} class={value().class}>
        {value().text}
      </Text>
    </View>
  );
}

export function JsonTreeViewer(props: JsonTreeViewerProps) {
  const treeRoot = computed(() => {
    try {
      const text = JSON.stringify(props.data);
      return text ? parseJsonToTree(text) : null;
    } catch {
      return null;
    }
  });
  const collapsed = signal<Set<string>>(
    new Set(getExpandableIdsAboveDepth(untracked(treeRoot), untracked(() => props.initiallyExpandedDepth ?? 2))),
  );
  const rows = computed(() => flattenTree(treeRoot(), collapsed()));

  const toggle = (id: string) => {
    const next = new Set(collapsed());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    collapsed.set(next);
  };

  props.handle?.({
    expandAll: () => collapsed.set(new Set()),
    collapseAll: () => {
      const root = treeRoot();
      if (root) collapsed.set(new Set(getAllExpandableIds(root)));
    },
  });

  return (
    <OverlayScroll class={props.class} fitContent={props.fitContent} contentClass="pe-1.5">
      <View style={{ direction: "ltr" }}>
        <List each={rows()} viewport="parent" estimatedItemSize={24} keyExtractor={(row) => row.key}>
          {(row, index) => (
            <Row
              row={row()}
              index={index()}
              testID={props.testID}
              onToggle={toggle}
              onCopyPath={props.onCopyPath}
            />
          )}
        </List>
      </View>
    </OverlayScroll>
  );
}
