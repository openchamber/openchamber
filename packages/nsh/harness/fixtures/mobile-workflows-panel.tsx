import { signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { MobileWorkflowsPanel } from "../../src/ui/mobile-workflows-panel";
import { WorkflowsPanel } from "../../src/ui/workflows-panel";
import { fixtureLocale, frameHeight, mobileWorkflowsPanelStates } from "../../src/ui/mobile-workflows-panel.states";
import { probe } from "../probe";

const CREATED_AS_CHROME_FORMATS_IT = "1 січ., 00:00";

function Frame({ state }: { state: (typeof mobileWorkflowsPanelStates)[number] }) {
  const { id, width, direction, directory, run } = state;
  const left = signal(false);
  const onLeave = probe(`${id}:onLeave`);
  return (
    <View testID={`${id}-frame`} style={{ width, height: frameHeight, direction }} class="shrink-0">
      {left() ? <View testID={`${id}-left`} class="flex-1" /> : (
        <MobileWorkflowsPanel
          testID={id}
          directory={directory}
          renderPanel={(panel) => (
            <WorkflowsPanel
              testID={`${id}-panel`}
              directory={panel.directory()}
              shown
              isMobile
              runs={run ? [run] : []}
              savedDirectory={directory}
              runViewProps={() => ({
                createdLabel: CREATED_AS_CHROME_FORMATS_IT,
                agentsViewProps: {
                  agentWait: (sessionId) => (sessionId === `ses_${id}` ? "permission" : null),
                  openChildSession: (sessionId, _label, agentDirectory) => {
                    probe(`${id}:open:${sessionId}:${agentDirectory}`)();
                    panel.onLeave();
                  },
                },
              })}
            />
          )}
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
