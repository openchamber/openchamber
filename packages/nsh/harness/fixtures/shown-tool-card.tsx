import "../../src/host/storage";

import { host, platform, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";
import type { WorkflowRunAction } from "@/lib/workflows/api";

import { setLocale } from "../../src/lib/i18n";
import { ShownToolCard } from "../../src/ui/shown-tool-card";
import { directory, secretFields, shownToolCardStates, shownToolPart, workflowRun } from "../../src/ui/shown-tool-card.states";
import { probe } from "../probe";

type State = typeof shownToolCardStates[number];
type ImageDownload = { path: string; directory: string; sessionId: string; messageId: string };

function fixture(state: State) {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  if (state.rtl) void setLocale("ar");
  useUIStore.setState({ agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: true });
  return (
    <View testID="fixture" class="w-full items-start" style={{ direction: state.rtl ? "rtl" : "ltr" }}>
      <View testID="card-frame" style={{ width: state.narrow ? 280 : 520 }}>
        <ShownToolCard
          part={shownToolPart(state)}
          testID={state.id}
          workflow={{
            run: workflowRun,
            status: "ready",
            workflowRunLook: () => ({ icon: "time", color: "var(--status-warning)", labelKey: "chat.workflow.state.awaitingApproval" }),
            sendWorkflowRunAction: async (run: typeof workflowRun, action: WorkflowRunAction) => probe(`${action}:${run.parentSessionId}:${run.id}`)(),
          }}
          images={{
            directory,
            downloadImage: async (request: ImageDownload) => probe(`download:${request.path}:${request.directory}:${request.sessionId}:${request.messageId}`)(),
          }}
          secretRequest={{ testID: state.id }}
          secretRun={{ testID: state.id, callWaiting: true, readSecretRunFields: async () => secretFields(state.id) }}
          secretForget={{ testID: state.id, callWaiting: true, readSecretRunFields: async () => secretFields(state.id) }}
        />
      </View>
    </View>
  );
}

export function ShownToolCardFixture() {
  return fixture(shownToolCardStates[0]);
}

export const shownToolCardVariants = shownToolCardStates.slice(1).map((state) => (
  [`shown-tool-card-${state.id}`, () => fixture(state)] as const
));
