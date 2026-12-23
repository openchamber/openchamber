import { computed } from "nsh";

import { isToolDiffPreviewOversized } from "../lib/tool-diff-preview-limit";
import type { DiffViewMode } from "./diff-view-toggle";
import { PlainDiffFallback } from "./plain-diff-fallback";
import ToolPartDiffPreview from "./tool-part-diff-preview";

export type DiffPreviewProps = {
  diff: string;
  diffViewMode: DiffViewMode;
  toolPartDiffPreviewPending?: boolean;
  plainLineHeight?: number;
  testID?: string;
};

export function DiffPreview(props: DiffPreviewProps) {
  const oversized = computed(() => isToolDiffPreviewOversized(props.diff));
  return () => oversized() || props.toolPartDiffPreviewPending ? (
    <PlainDiffFallback diff={props.diff} lineHeight={props.plainLineHeight} testID={props.testID} />
  ) : (
    <ToolPartDiffPreview diff={props.diff} diffViewMode={props.diffViewMode} />
  );
}
