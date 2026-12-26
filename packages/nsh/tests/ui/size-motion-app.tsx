import { mount, signal, Text, View } from "nsh";
import type { LayoutAnimationAnimation } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";
import type { UsageWindow } from "@/types";

import { ContextPanelContent, type ContextPanelContentProps } from "../../src/ui/context-sidebar-tab";
import { EditorTreeColumn } from "../../src/ui/editor-tree-column";
import { createRingTransition } from "../../src/ui/motion/ring-transition";
import { createSizeTransition, PANEL_EASING } from "../../src/ui/motion/size-transition";
import { UsagePage } from "../../src/ui/usage-page";
import { usagePageStates, usageScope } from "../../src/ui/usage-page.states";
import { UsageProgressBar } from "../../src/ui/usage-progress-bar";

const percent = signal<number | null>(20);
const held = signal(false);
const treeVisible = signal(true);
const played = signal<LayoutAnimationAnimation[]>([]);
const ring = createRingTransition(percent, () => (percent() ?? 0) >= 80 ? "critical" : "safe");

useUIStore.getState().setContextEditorTreeWidth(240);
useConfigStore.setState(JSON.parse(JSON.stringify({
  providers: [{ id: "fixture", name: "Fixture", models: [{ id: "fixture", name: "Fixture", limit: { context: 1000, output: 100 } }] }],
})));

const messages = (): ContextPanelContentProps["sessionMessages"] => [{
  info: {
    id: "answer", sessionID: "ses_context", role: "assistant", time: { created: 1, completed: 2 },
    modelID: "fixture", providerID: "fixture", agent: "build", cost: 0,
    tokens: { input: (percent() ?? 0) * 10, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  },
  parts: [],
}];

const displayMode = signal<"usage" | "remaining">("usage");
const format = { valueLabel: (_window: UsageWindow, value: number | null) => `${value}%`, resetLabel: () => "", resetDuration: () => null, windowLabel: (title: string) => title };
const quota = (id: string) => {
  const state = usagePageStates.find((entry) => entry.id === id);
  if (!state?.result?.usage) throw new Error(`No usage in ${id}`);
  const { result } = state;
  const used = percent() ?? 0;
  const windows = { "5h": { ...result.usage.windows["5h"], usedPercent: used, remainingPercent: 100 - used } };
  const models = result.usage.models && Object.fromEntries(Object.keys(result.usage.models).map((name) => [name, { windows }]));
  const consoleBudgets = result.usage.consoleBudgets && { ...result.usage.consoleBudgets, budgets: result.usage.consoleBudgets.budgets.map((budget) => ({ ...budget, usedPercent: used })) };
  return usageScope({ ...state, result: { ...result, usage: { windows: models ? {} : windows, ...(models && { models }), ...(consoleBudgets && { consoleBudgets }) } } });
};

const provider = signal<"claude" | "codex">("claude");
const twoProviders = () => {
  const scope = quota("sources");
  const [first] = scope.results;
  if (!first?.usage) throw new Error("No usage in sources");
  const windows = { "5h": { ...first.usage.windows["5h"], usedPercent: 60, remainingPercent: 40 } };
  return { ...scope, results: [{ ...first, providerId: "claude" as const }, { ...first, providerId: "codex" as const, usage: { ...first.usage, windows } }] };
};

function App() {
  const view = {
    animateLayout: (animation?: LayoutAnimationAnimation) => { if (animation) played.set([...played(), animation]); },
  };
  createSizeTransition({ size: () => { const value = percent(); return value === null ? null : `${value}%`; }, view: () => view, duration: 200, bezier: PANEL_EASING, disabled: held });
  return (
    <View class="self-start bg-background p-4 text-foreground">
      {[0, 20, 70, 90].map((value) => <View testID={`to-${value}`} role="button" onPress={() => percent.set(value)}><Text>{`to ${value}`}</Text></View>)}
      <View testID="to-none" role="button" onPress={() => percent.set(null)}><Text>to none</Text></View>
      <View testID="hold" role="button" onPress={() => held.set(!held())}><Text>hold</Text></View>
      <View testID="tree-toggle" role="button" onPress={() => treeVisible.set(!treeVisible())}><Text>tree</Text></View>
      <Text testID="played">{`played ${JSON.stringify(played())}`}</Text>
      <Text testID="ring">{`ring ${JSON.stringify(ring())}`}</Text>
      <View style={{ width: 200 }}><UsageProgressBar testID="bar" percent={percent()} /></View>
      <View style={{ width: 400, height: 40 }} class="flex-row">
        <EditorTreeColumn testID="tree" visible={treeVisible()} side="left"><Text>file</Text></EditorTreeColumn>
      </View>
      <View style={{ width: 420, height: 600 }}><ContextPanelContent testID="context" currentSessionId="ses_context" sessions={[]} sessionMessages={messages()} /></View>
      <View testID="to-remaining" role="button" onPress={() => displayMode.set("remaining")}><Text>remaining</Text></View>
      <View testID="to-codex" role="button" onPress={() => provider.set("codex")}><Text>codex</Text></View>
      <View style={{ width: 600, height: 160 }}>
        <UsagePage testID="switched" selectedProviderId={provider()} scope={twoProviders()} display={{ displayMode: displayMode(), resetDisplay: "absolute", format }} />
      </View>
      {["sources", "models"].map((id) => (
        <View style={{ width: 600, height: 600 }}>
          <UsagePage testID={id} selectedProviderId="opencode-go" scope={quota(id)} display={{ displayMode: displayMode(), resetDisplay: "absolute", format }} />
        </View>
      ))}
    </View>
  );
}

mount(() => <App />);
