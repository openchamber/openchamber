import { computed, Text, View } from "nsh";

import { getToolDiffPreviewText } from "../lib/tool-diff-preview-limit";

type PlainDiffFallbackProps = {
  diff: string;
  lineHeight?: number;
  testID?: string;
};

export const CHAT_LINE_HEIGHT = 26;
const PREVIEW_TEXT = "max-w-full self-start font-mono text-[12px] text-syntax-foreground select-text";

export function PlainDiffFallback(props: PlainDiffFallbackProps) {
  const preview = computed(() => getToolDiffPreviewText(props.diff).replace(/\n$/, ""));
  return (
    <View testID={props.testID} selectable class="w-full shrink-0 overflow-hidden rounded-[9px] bg-syntax-background p-2">
      {preview() ? <Text class={PREVIEW_TEXT} style={{ lineHeight: props.lineHeight ?? 18 }}>{preview()}</Text> : null}
    </View>
  );
}
