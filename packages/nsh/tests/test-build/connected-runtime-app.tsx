import "../../src/host/install";

import { computed, mount, signal, Text, untracked, View } from "nsh";
import type { Status } from "openchamber-native";

import { getRuntimeApiBaseUrl, getRuntimeKey } from "@/lib/runtime-switch";
import { getRuntimeUrlResolver } from "@/lib/runtime-url";
import { createConnectedRuntimeGate } from "../../src/testbuild/TestBuild";

const server = "https://runtime.example.test";
const status = signal<Status>({ state: "connecting", server, project: "/work/app", error: "" });
const ready = computed(createConnectedRuntimeGate(status));

function RuntimeConsumer() {
  const key = untracked(getRuntimeKey);
  const base = untracked(getRuntimeApiBaseUrl);
  const clip = getRuntimeUrlResolver().authenticatedAsset("/api/fs/raw", { path: "/clip.mp4" });
  return (
    <View>
      <Text testID="runtime-at-mount">{`${key} ${base}`}</Text>
      <Text testID="clip-at-mount">{clip}</Text>
    </View>
  );
}

mount(() => (
  <View class="flex-1">
    <View role="button" testID="open-connection" class="h-8 w-32" onPress={() => status.update((current) => ({ ...current, state: "open" }))}>
      <Text>Open connection</Text>
    </View>
    {ready() ? <RuntimeConsumer /> : null}
  </View>
));
