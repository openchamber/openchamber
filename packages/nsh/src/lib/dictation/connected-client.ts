import { DictationClient } from "@/lib/dictation/dictation-client";
import { openRuntimeWebSocket } from "@/lib/relay/runtime-socket";
import { getActiveRelayTunnel } from "@/lib/relay/runtime-tunnel";
import { refreshRuntimeUrlAuthToken } from "@/lib/runtime-auth";
import { getRuntimeUrlResolver } from "@/lib/runtime-url";

import { openConnectedSocket } from "../../state/runtime-apis-bridge";
import { subscribeRuntimeEndpointChanged } from "../../state/runtime-switch";

async function openSocket() {
  await refreshRuntimeUrlAuthToken().catch(() => undefined);
  const url = getRuntimeUrlResolver().websocket("/api/dictation/ws");
  return getActiveRelayTunnel() ? openRuntimeWebSocket(url) : openConnectedSocket(url, "dictation");
}

let client: DictationClient | null = null;

export function connectedDictationClient(): DictationClient {
  if (!client) {
    const made = new DictationClient(openSocket);
    subscribeRuntimeEndpointChanged(() => made.cancelAllForRuntimeSwitch());
    client = made;
  }
  return client;
}
