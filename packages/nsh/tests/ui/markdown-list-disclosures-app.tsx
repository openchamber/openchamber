import { mount, View } from "nsh";

import { MarkdownContent } from "../../src/ui/markdown-renderer-impl";

const box = (name: string) => `  <details><summary>${name}</summary>inside</details>`;
const TIGHT = ["- one", box("two"), box("three"), "- four", box("five"), "- six"].join("\n");
const TOP = ["one", "", box("two"), "", "three"].join("\n");

mount(() => (
  <View style={{ width: 560 }}>
    <MarkdownContent testID="tight" content={TIGHT} />
    <MarkdownContent testID="top" content={TOP} />
    <MarkdownContent testID="plain" content={"- one\n- two"} />
  </View>
));
