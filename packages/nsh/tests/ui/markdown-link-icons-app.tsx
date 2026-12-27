import { mount, signal, Text, View } from "nsh";

import { MarkdownContent, SimpleMarkdownRenderer } from "../../src/ui/markdown-renderer-impl";
import type { MarkdownFileReaders } from "../../src/ui/markdown-renderer-impl";

const readers: MarkdownFileReaders = {
  routePath: (path) => path,
  checkFile: async (path) => (path === "/repo/src/app.ts" ? "exists" : "missing"),
  findUniqueByName: async () => null,
  openFile: () => undefined,
};
const DOCS = "https://docs.example.com/guide";
const EVERYWHERE = [
  `## Heading [one](${DOCS})`, `- item **bold [two](${DOCS})**`, `> quote [three](${DOCS})`,
  `| Head [four](${DOCS}) |\n| --- |\n| cell [five](${DOCS}) |`, `Note[^1]`, `[^1]: foot [six](${DOCS})`,
].join("\n\n");
const FILE = `See [src/app.ts](${DOCS}) and [src/gone.ts](${DOCS}).`;

function MarkdownLinkIconsApp() {
  const streamed = signal("Read ");
  return (
    <View style={{ width: 560 }}>
      <MarkdownContent testID="chat" content={`Read [the guide](${DOCS}), https://auto.example.com/a and www.plain.example.com.`} />
      <SimpleMarkdownRenderer testID="description" content={`Fixes [the task](https://tracker.example.com/APP-1).`} />
      <MarkdownContent testID="everywhere" content={EVERYWHERE} />
      <MarkdownContent testID="local" content={"[file](docs/a.md) [mail](mailto:a@example.com) [part](#part) [app](openchamber://settings) `https://code.example.com`"} />
      <MarkdownContent testID="copy" purpose="copy" content={`[the guide](${DOCS})`} />
      <MarkdownContent testID="image" purpose="image" content={`[the guide](${DOCS})`} />
      <MarkdownContent testID="file" content={FILE} directory="/repo" fileReaders={readers} />
      <MarkdownContent testID="badge" content={`[![build](https://img.example.com/b.png)](${DOCS})`} />
      <MarkdownContent testID="streamed" isStreaming content={streamed()} />
      <View testID="more" onPress={() => streamed.set(`${streamed()}[the guide](${DOCS}) `)}><Text>More</Text></View>
    </View>
  );
}

mount(MarkdownLinkIconsApp);
