import { host, signal, Storage, View } from "nsh";

import { MarkdownSvg } from "../../src/ui/markdown-svg";
import { markdownSvgStates } from "../../src/ui/markdown-svg.states";
import type { MarkdownSvgState } from "../../src/ui/markdown-svg.states";
import { probe } from "../probe";

function Frame({ state }: { state: MarkdownSvgState }) {
  const { id, width, direction, props, outcome } = state;
  const failed = signal(false);
  const recordFailure = probe(id);

  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      {failed() ? (
        <View testID={`${id}-failed`} class="h-4" />
      ) : (
        <MarkdownSvg
          {...props}
          testID={id}
          blockRef={host.params.observeSource === "true" ? (block) => {
            void Storage.setItem(`${id}-source`, block.getSource());
          } : undefined}
          onSvgFailure={outcome === "failed" ? () => {
            recordFailure();
            failed.set(true);
          } : undefined}
        />
      )}
    </View>
  );
}

export function MarkdownSvgFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {markdownSvgStates.map((state) => <Frame state={state} />)}
    </View>
  );
}
