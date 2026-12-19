import { View } from "nsh";
import type { TextStyle, ViewStyle } from "nsh";

import { CopyToolOutputButton } from "./copy-tool-output-button";
import { HighlightedCode } from "./highlighted-code";

export type CommandOutputProps = {
  output: string;
  language: string;
  testID?: string;
};

const collapsedCode: ViewStyle = {
  backgroundColor: "transparent",
  margin: 0,
  padding: 0,
  borderRadius: 0,
  overflow: "visible",
};

const codeText: TextStyle = {
  backgroundColor: "transparent",
  padding: 0,
  fontSize: 12,
  lineHeight: 22,
  letterSpacing: 0,
  fontWeight: 400,
};

export function CommandOutput(props: CommandOutputProps) {
  return (
    <View testID={props.testID} class="relative w-full min-h-7 text-[12px] text-muted-foreground">
      <View class="absolute inset-e-1 top-1 z-10">
        <CopyToolOutputButton
          output={props.output}
          testID={props.testID ? `${props.testID}-copy` : undefined}
        />
      </View>
      <View class="pe-8">
        <HighlightedCode
          language={props.language}
          code={props.output}
          style={collapsedCode}
          codeStyle={codeText}
          wrap
        />
      </View>
    </View>
  );
}
