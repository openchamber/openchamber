import { computed, Text, View } from "nsh";
import { PatchDiff } from "openchamber-native";

import { getDiffPatchEntries, type DiffPatchEntry } from "@/components/chat/message/parts/toolDiffUtils";

import { PlainDiffFallback } from "./plain-diff-fallback";

export type MarkdownDiffPreviewProps = {
  source: string;
  entries?: readonly DiffPatchEntry[];
  testID?: string;
};

export function prepareMarkdownDiffPatch(source: string): string {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const snippet = lines.some((line) => /^[+-]/.test(line))
    && lines.every((line) => /^[ +-]/.test(line))
    && !lines.some((line) => /^(---|\+\+\+) /.test(line));
  return snippet
    ? `@@ -1,${lines.filter((line) => !line.startsWith("+")).length} +1,${lines.filter((line) => !line.startsWith("-")).length} @@\n${source}`
    : source;
}

export function MarkdownDiffPreview(props: MarkdownDiffPreviewProps) {
  const richEntries = computed(() => {
    const entries = props.entries ?? getDiffPatchEntries(undefined, prepareMarkdownDiffPatch(props.source), (path) => path);
    return entries.length && entries.every((entry) => entry.renderMode === "diff") ? entries : null;
  });
  const partID = (part: string) => props.testID && `${props.testID}-${part}`;

  return (
    <If when={richEntries() !== null} else={<PlainDiffFallback testID={partID("fallback")} diff={props.source} />}>
      <Each of={richEntries()} key={(entry) => entry.id}>
        {(entry, index) => (
          <View testID={partID(`entry-${index() + 1}`)} class="w-full shrink-0">
            <If when={entry().title !== "Diff"}>
              <View testID={partID(`entry-${index() + 1}-title`)} class="px-3 py-1">
                <Text class="text-start text-[12.5px] leading-[18px] text-muted-foreground break-all antialiased select-text">
                  {entry().title}
                </Text>
              </View>
            </If>
            <PatchDiff patch={entry().patch} />
          </View>
        )}
      </Each>
    </If>
  );
}

export default MarkdownDiffPreview;
