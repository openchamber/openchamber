import { computed, resource, View } from "nsh";
import type { JSX } from "nsh";

import { isToolDiffPreviewOversized } from "../lib/tool-diff-preview-limit";
import { PlainDiffFallback } from "./plain-diff-fallback";

type PreviewComponent = (props: { source: string; testID?: string }) => JSX.Element;
type PreviewLoader = () => Promise<PreviewComponent>;

export type MarkdownDiffProps = {
  source: string;
  incomplete: boolean;
  testID?: string;
  loadPreview?: PreviewLoader;
};

const loadPreview: PreviewLoader = () => import("./markdown-diff-preview").then(({ default: Preview }) => Preview);

export function MarkdownDiff(props: MarkdownDiffProps) {
  const rich = computed(() => !props.incomplete && !isToolDiffPreviewOversized(props.source));
  const preview = resource(
    () => rich() && (props.loadPreview ?? loadPreview),
    (load) => load(),
  );
  const partID = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  return (
    <View testID={props.testID} class="w-full min-w-0" style={{ direction: "ltr" }}>
      {(() => {
        const Preview = rich() ? preview() : undefined;
        return Preview
          ? <Preview source={props.source} testID={partID("preview")} />
          : <PlainDiffFallback diff={props.source} testID={partID("plain")} />;
      })()}
    </View>
  );
}
