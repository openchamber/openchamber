import { cleanup, host, mount, signal, Text, View } from "nsh";

import { PlanView } from "../../src/ui/plan-view";

const document = { status: "ready" as const, key: "plan", raw: "# Plan\n\nFirst read", path: null };

function App() {
  const visible = signal(true);
  const saved = signal<string | null>("# Plan\n\nSaved later");
  cleanup(host.on("toggle", () => {
    saved.set(null);
    visible.set(!visible());
  }));
  return (
    <View class="h-full">
      <Text>{visible() ? "shown" : "hidden"}</Text>
      <PlanView testID="plan" visible={visible()} document={document} readDocument={async () => saved()} pollIntervalMs={50} />
    </View>
  );
}

mount(App);
