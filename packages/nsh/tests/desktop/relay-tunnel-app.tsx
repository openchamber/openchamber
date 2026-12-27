import "../../src/host/install";

import { Text, View, mount } from "nsh";

import { relayTunnelBridge } from "../../src/desktop/tunnels";

const bridge = relayTunnelBridge("main");
const answer = new Uint8Array([104, 105]);

mount(() => (
  <View
    testID="answer"
    role="button"
    onPress={() => {
      bridge.relayDevTunnelPost("one", { type: "ready" });
      bridge.relayDevTunnelPost("one", { type: "data", data: answer.buffer });
      bridge.relayDevTunnelPost("one", { type: "data", data: answer });
      bridge.relayDevTunnelPost("one", { type: "close" });
    }}
  >
    <Text>Answer</Text>
  </View>
));
