import { computed, Text, View } from "nsh";

import { getToolDiffPreviewText } from "../lib/tool-diff-preview-limit";

type PlainDiffFallbackProps = {
  diff: string;
  testID?: string;
  measuredLines?: readonly [first: number, last: number];
};

const PREVIEW_TEXT = "max-w-full self-start font-mono text-[12px] leading-[18px] text-syntax-foreground select-text";

export function PlainDiffFallback(props: PlainDiffFallbackProps) {
  const preview = computed(() => getToolDiffPreviewText(props.diff));
  const content = () => {
    const text = preview();
    if (!text) return null;
    const { testID, measuredLines } = props;
    if (!testID || !measuredLines) return <Text class={PREVIEW_TEXT}>{text}</Text>;

    const lines = text.split("\n");
    const [first, last] = measuredLines;
    const before = lines.slice(0, first - 1);
    const after = lines.slice(last);
    return (
      <>
        {before.length > 0 && <Text testID={`${testID}-offscreen-before`} class={PREVIEW_TEXT}>{before.join("\n")}</Text>}
        {lines.slice(first - 1, last).map((line, index) => (
          <Text testID={`${testID}-line-${first + index}`} class={PREVIEW_TEXT}>{line}</Text>
        ))}
        {after.length > 0 && <Text testID={`${testID}-offscreen-after`} class={PREVIEW_TEXT}>{after.join("\n")}</Text>}
      </>
    );
  };
  return (
    <View testID={props.testID} selectable class="w-full shrink-0 overflow-hidden rounded-[9px] bg-syntax-background p-2">
      {content()}
    </View>
  );
}
