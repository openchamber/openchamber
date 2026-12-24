import { mount, View } from "nsh";

import { MarkdownContent } from "../../src/ui/markdown-renderer-impl";

const content = (name: string) =>
  `## Title **${name} heading**\n\nProse **${name} prose**\n\n> ${name} said **${name} quote**\n>\n> ### Inside **${name} inner title**\n\n| Head **${name} header** | Second |\n| --- | --- |\n| Cell **${name} cell** | Other |`;

function MarkdownStrongApp() {
  return (
    <View style={{ width: 560 }}>
      <MarkdownContent testID="tool" variant="tool" content={content("tool")} />
      <MarkdownContent testID="reasoning" variant="reasoning" content={content("reasoning")} />
      <MarkdownContent testID="streamed" variant="tool" isStreaming content={content("streamed")} />
    </View>
  );
}

mount(MarkdownStrongApp);
