import { computed, Text, View } from "nsh";

import { getToolDiffPreviewText } from "../lib/tool-diff-preview-limit";

type PlainDiffFallbackProps = {
  diff: string;
  testID?: string;
};

const PREVIEW_TEXT = "max-w-full self-start font-mono text-[12px] leading-[18px] text-syntax-foreground select-text";

export function PlainDiffFallback(props: PlainDiffFallbackProps) {
  const preview = computed(() => getToolDiffPreviewText(props.diff));
  return (
    <View testID={props.testID} selectable class="w-full shrink-0 overflow-hidden rounded-[9px] bg-syntax-background p-2">
      {preview() ? <Text class={PREVIEW_TEXT}>{preview()}</Text> : null}
    </View>
  );
}
