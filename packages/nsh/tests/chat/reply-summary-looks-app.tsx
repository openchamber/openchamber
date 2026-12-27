import "../../src/host/install";

import { mount, View } from "nsh";

import { ChatPartText } from "../../src/chat/part-text";

const fold = (summary: string) => `<details><summary>${summary}</summary>\n\nbody\n\n</details>`;
const quoted = (text: string) => text.split("\n").map((line) => `> ${line}`.trimEnd()).join("\n");
const REPLY = [
  "plainwords", fold("topfold"), quoted(`quotewords\n\n${fold("quotefold")}`), quoted(`[!NOTE]\nalertwords\n\n${fold("alertfold")}`),
  fold("<h1>headone</h1>"), fold("<h3>headthree</h3>"),
].join("\n\n");

mount(() => (
  <View class="flex-1 bg-background">
    <View style={{ width: 720 }}>
      <ChatPartText partId="" variant="assistant" pending={{ text: REPLY, files: [] }} />
    </View>
  </View>
));
