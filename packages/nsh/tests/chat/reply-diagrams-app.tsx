import "../../src/host/install";

import { mount, View } from "nsh";

import { ChatPartText } from "../../src/chat/part-text";

const TEXT = [
  "Before.", "```mermaid\nflowchart LR\n  A[Draft] --> B[Publish]\n```",
  "Between.", "```mermaid\nthis is not a diagram\n```",
  "```mermaid\nflowchart TD\n  C[One] --> D[Two]\n```",
].join("\n\n");

mount(() => (
  <View class="flex-1 bg-background" style={{ width: 720 }}>
    <ChatPartText partId="" variant="user" pending={{ text: TEXT, files: [] }} />
  </View>
));
