import { cleanup, effect, host, mount, signal, Text, untracked, View } from "nsh";

import { comingChatWidth, expectChatGrowth, noteChatWidth } from "../../src/ui/motion/chat-width";

function App() {
  noteChatWidth(900);
  const widths = signal<number[]>([]);
  effect(() => {
    const width = comingChatWidth(900);
    widths.set([...untracked(widths), width]);
  });
  cleanup(host.on("grow", () => expectChatGrowth(-300)));
  return <View><Text>{`widths ${widths().join(" ")}`}</Text></View>;
}

mount(App);
