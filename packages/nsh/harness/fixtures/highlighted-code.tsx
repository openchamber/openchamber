import { host, platform, View } from "nsh";

import { HighlightedCode } from "../../src/ui/highlighted-code";
import { highlightedCodeStates } from "../../src/ui/highlighted-code.states";
import { probe } from "../probe";

export function HighlightedCodeFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {highlightedCodeStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} class="flex-col" style={{ width, direction }}>
          <HighlightedCode
            testID={id}
            code={props.code}
            language={props.language}
            wrap={props.wrap}
            preserveLineEndings={props.preserveLineEndings}
            style={props.transparent ? { backgroundColor: "transparent" } : undefined}
          />
        </View>
      ))}
    </View>
  );
}
