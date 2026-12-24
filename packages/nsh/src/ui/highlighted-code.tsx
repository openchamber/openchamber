import { View } from "nsh";
import type { TextStyle, ViewStyle } from "nsh";
import { TextView } from "nsh/base";

import { cx } from "./class-names";

export type HighlightedCodeProps = {
  code: string;
  language: string;
  class?: string;
  style?: ViewStyle;
  codeStyle?: TextStyle;
  wrap?: boolean;
  preserveLineEndings?: boolean;
  testID?: string;
};

const CODE_BLOCK = "m-0 rounded-none border-0 bg-transparent p-0";
const CODE_TEXT = "p-0 font-mono text-[12px] leading-[18px] text-syntax-foreground";

const codeOf = (code: string, preserveLineEndings: boolean) => {
  const text = preserveLineEndings ? code : code.replace(/\r\n?/g, "\n");
  return text.endsWith("\n") ? text.slice(0, -1) : text;
};

export function HighlightedCode(props: HighlightedCodeProps) {
  return () => (
    <View testID={props.testID} class={cx("bg-syntax-background text-[12px] text-syntax-foreground", props.class)} style={props.style}>
      <TextView
        selectable
        codeBlockLanguageLabel={false}
        codeBlockScrollbar={false}
        document={{
          blocks: [
            {
              type: "codeBlock",
              language: (props.language || "text").toLowerCase(),
              code: codeOf(props.code, props.preserveLineEndings === true),
              wrap: props.wrap === true,
            },
          ],
        }}
        classes={{ root: "bg-transparent", codeBlock: CODE_BLOCK, codeBlockScroll: "p-0", codeBlockCode: CODE_TEXT }}
        styles={props.codeStyle ? { codeBlockCode: props.codeStyle } : undefined}
      />
    </View>
  );
}
