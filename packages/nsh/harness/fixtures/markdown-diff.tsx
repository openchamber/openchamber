import { host, platform, View } from "nsh";

import { MarkdownDiff } from "../../src/ui/markdown-diff";
import type { MarkdownDiffProps } from "../../src/ui/markdown-diff";
import { markdownDiffStates } from "../../src/ui/markdown-diff.states";
import { probe } from "../probe";

type PreviewLoader = NonNullable<MarkdownDiffProps["loadPreview"]>;

const pendingPreview: PreviewLoader = () => new Promise(() => {});
const failedPreview: PreviewLoader = () =>
  Promise.reject(new Error("Preview module did not load")).finally(probe("preview-load-failed"));

export function MarkdownDiffFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const failed = host.params.case === "failed-load";
  const states = failed ? [markdownDiffStates.loading] : Object.values(markdownDiffStates);
  return (
    <View testID="fixture" class="self-start items-start gap-1.5 bg-background p-3 text-foreground">
      {states.map(({ id, width, direction, preview, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <MarkdownDiff
            testID={id}
            {...props}
            loadPreview={failed ? failedPreview : preview === "pending" ? pendingPreview : undefined}
          />
        </View>
      ))}
    </View>
  );
}
