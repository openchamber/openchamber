import { signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { MobileWorkflowsPanel } from "../../src/ui/mobile-workflows-panel";
import { fixtureLocale, frameHeight, mobileWorkflowsPanelStates } from "../../src/ui/mobile-workflows-panel.states";
import { probe } from "../probe";

function Frame({ state }: { state: (typeof mobileWorkflowsPanelStates)[number] }) {
  const { id, width, direction, directory, run } = state;
  const left = signal(false);
  const onLeave = probe(`${id}:onLeave`);
  const workflowPanelProps = {
    shown: true,
    isMobile: true,
    runs: run ? [run] : [],
    savedDirectory: directory,
    agentWaits: run ? { [`ses_${id}`]: "permission" as const } : {},
    setCurrentSession: async (sessionId: string, directoryHint?: string | null) => probe(`${id}:open:${sessionId}:${directoryHint}`)(),
  };
  return (
    <View testID={`${id}-frame`} style={{ width, height: frameHeight, direction }} class="shrink-0">
      {left() ? <View testID={`${id}-left`} class="flex-1" /> : (
        <MobileWorkflowsPanel
          testID={id}
          directory={directory}
          workflowPanelProps={workflowPanelProps}
          onLeave={() => {
            onLeave();
            left.set(true);
          }}
        />
      )}
    </View>
  );
}

export function MobileWorkflowsPanelFixture() {
  void showLocale(fixtureLocale);
  return () => locale() === fixtureLocale ? (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      <View class="flex-row items-start gap-3">
        {mobileWorkflowsPanelStates.slice(0, 3).map((state) => <Frame state={state} />)}
      </View>
      <View class="flex-row items-start gap-3">
        {mobileWorkflowsPanelStates.slice(3).map((state) => <Frame state={state} />)}
      </View>
    </View>
  ) : null;
}
