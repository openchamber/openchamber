import { View } from "nsh";

import { MarkdownContent, MarkdownRenderer, SimpleMarkdownRenderer } from "../../src/ui/markdown-renderer-impl";
import { markdownRendererImplStates } from "../../src/ui/markdown-renderer-impl.states";
import type { MarkdownRendererImplState } from "../../src/ui/markdown-renderer-impl.states";
import { probe } from "../probe";

function Markdown(props: { state: MarkdownRendererImplState }) {
  const { state } = props;
  const onLinkPress = (url: string) => probe(`${state.id}:link:${url}`)();
  if (state.render === "renderer") {
    return (
      <MarkdownRenderer
        testID={state.id}
        content={state.content}
        messageId={`msg_${state.id}`}
        isAnimated={false}
        variant={state.variant}
        isStreaming={state.isStreaming}
        onLinkPress={onLinkPress}
      />
    );
  }
  if (state.render === "simple") {
    return (
      <SimpleMarkdownRenderer
        testID={state.id}
        content={state.content}
        allowRawHtml={state.allowRawHtml}
        frontmatter={state.frontmatter}
        parsedFrontmatter={state.parsedFrontmatter}
        onLinkPress={onLinkPress}
      />
    );
  }
  return (
    <MarkdownContent
      testID={state.id}
      content={state.content}
      variant={state.variant}
      mode={state.isStreaming ? "streaming" : "static"}
      isStreaming={state.isStreaming}
      allowRawHtml={state.allowRawHtml}
      onLinkPress={onLinkPress}
    />
  );
}

export function MarkdownRendererImplFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {markdownRendererImplStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <Markdown state={state} />
        </View>
      ))}
    </View>
  );
}
