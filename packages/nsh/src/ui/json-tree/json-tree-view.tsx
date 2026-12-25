import { computed, Text, View } from "nsh";

import { Button } from "../button";
import { Icon } from "../icon";
import { JsonTreeViewer } from "./json-tree-viewer";
import type { JsonTreeViewerHandle } from "./json-tree-viewer";
import { stripJsonComments } from "./strip-json-comments";

export type JsonTreeViewLabels = {
  emptyJson: string;
  invalidJson: string;
  invalidJsonTitle: string;
  expandAll: string;
  collapseAll: string;
};

const DEFAULT_LABELS: JsonTreeViewLabels = {
  emptyJson: "Empty JSON content",
  invalidJson: "Invalid JSON",
  invalidJsonTitle: "Invalid JSON",
  expandAll: "Expand All",
  collapseAll: "Collapse All",
};

export type JsonTreeViewProps = {
  jsonString: string;
  format?: "json" | "jsonc";
  class?: string;
  maxHeight?: number;
  initiallyExpandedDepth?: number;
  onCopyPath?: (path: string) => void;
  labels?: Partial<JsonTreeViewLabels>;
  testID?: string;
};

type Parsed = { ok: true; data: unknown } | { ok: false; error: string };

export function JsonTreeView(props: JsonTreeViewProps) {
  const label = (key: keyof JsonTreeViewLabels) => props.labels?.[key] ?? DEFAULT_LABELS[key];
  const parsed = computed<Parsed>(() => {
    try {
      const trimmed = props.jsonString.trim();
      if (!trimmed) return { ok: false, error: label("emptyJson") };
      const source = props.format === "jsonc" ? stripJsonComments(trimmed, { trailingCommas: true }) : trimmed;
      return { ok: true, data: JSON.parse(source) };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : label("invalidJson") };
    }
  });
  const failed = computed(() => !parsed().ok);
  const empty = computed(() => {
    const result = parsed();
    return result.ok && result.data === null;
  });
  const data = () => {
    const result = parsed();
    return result.ok ? result.data : null;
  };
  const error = () => {
    const result = parsed();
    return result.ok ? "" : result.error;
  };
  const partID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  let viewer: JsonTreeViewerHandle | undefined;

  return (
    <View testID={props.testID} class={`min-h-0 ${props.class ?? ""}`}>
      {failed() ? (
        <View
          testID={partID("card")}
          class="rounded-[7px] border border-interactive-border bg-syntax-background p-4 text-syntax-foreground antialiased"
        >
          <Text testID={partID("title")} class="mb-1 text-[16px] leading-[24px] font-medium text-syntax-foreground">
            {label("invalidJsonTitle")}
          </Text>
          <Text
            testID={partID("message")}
            class="font-mono text-[12px] leading-[16px] text-muted-foreground"
            style={props.jsonString.trim() ? { direction: "ltr" } : undefined}
          >
            {error()}
          </Text>
        </View>
      ) : empty() ? null : (
        <>
          <View class="shrink-0 flex-row items-center gap-1 border-b border-interactive-border px-2 py-1 antialiased">
            <Button testID={partID("expand")} variant="ghost" size="xs" class="gap-1 px-1.5 text-muted-foreground" onPress={() => viewer?.expandAll()}>
              <Icon name="arrow-down-s" class="size-4" />
              <Text class="text-[12px] leading-[16px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[21.3333px]">{label("expandAll")}</Text>
            </Button>
            <Button testID={partID("collapse")} variant="ghost" size="xs" class="gap-1 px-1.5 text-muted-foreground" onPress={() => viewer?.collapseAll()}>
              <Icon name="arrow-up-s" class="size-4" />
              <Text class="text-[12px] leading-[16px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[21.3333px]">{label("collapseAll")}</Text>
            </Button>
          </View>
          <View
            testID={partID("body")}
            class={`min-h-0 bg-syntax-background py-1 text-syntax-foreground antialiased ${props.maxHeight === undefined ? "flex-1" : "shrink"}`}
            style={props.maxHeight === undefined ? undefined : { maxHeight: props.maxHeight }}
          >
            <JsonTreeViewer
                data={data()}
                class={props.maxHeight === undefined ? "flex-1" : "shrink"}
                fitContent={props.maxHeight !== undefined}
                initiallyExpandedDepth={props.initiallyExpandedDepth}
                onCopyPath={props.onCopyPath}
                handle={(handle) => {
                  viewer = handle;
                }}
                testID={props.testID}
              />
          </View>
        </>
      )}
    </View>
  );
}
