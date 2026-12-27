import { mount, signal, Text, View } from "nsh";
import { TextView } from "nsh/base";

import { MarkdownContent } from "../../src/ui/markdown-renderer-impl";

let count = 0;
const parses = signal(0);
const parse = TextView.parse;
TextView.parse = (...given) => {
  count += 1;
  return parse(...given);
};

const MIDDLE = "Before\n\n> In the middle\n\nAfter";
const OPENING = "> Opening\n\nAfter";
const updates = signal(0);
const grown = (text: string) => text + " more".repeat(updates());

function MarkdownQuoteEdgesApp() {
  return (
    <View style={{ width: 560 }}>
      <Text testID="parses">{`parses ${parses()}`}</Text>
      <View testID="update" onPress={() => updates.set(updates() + 1)}><Text>Update</Text></View>
      <View testID="count" onPress={() => parses.set(count)}><Text>Count</Text></View>
      <View testID="middle-frame"><MarkdownContent testID="middle" variant="reasoning" isStreaming content={grown(MIDDLE)} /></View>
      <View testID="reply-frame"><MarkdownContent testID="reply" isStreaming content={grown(MIDDLE)} /></View>
      <View testID="opening-frame"><MarkdownContent testID="opening" variant="reasoning" isStreaming content={grown(OPENING)} /></View>
      <View testID="closing-frame"><MarkdownContent testID="closing" content={"Before\n\n> Closing\nlazy line\n\n[link]: https://example.com"} /></View>
      <View testID="code-frame"><MarkdownContent testID="code" content={"Before\n\n```\n> not a quote\n```"} /></View>
    </View>
  );
}

mount(MarkdownQuoteEdgesApp);
