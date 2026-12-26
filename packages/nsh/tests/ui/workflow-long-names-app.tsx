import "../../src/host/install";

import { mount, View } from "nsh";

import { WorkflowAgentsView } from "../../src/ui/workflow-agents-view";
import { workflowAgentsViewRun } from "../../src/ui/workflow-agents-view.states";
import { WorkflowsNavigator } from "../../src/ui/workflows-navigator";
import { workflowsNavigatorRuns, workflowsNavigatorTitles } from "../../src/ui/workflows-navigator.states";

const LONG = "a-workflow-whose-name-is-far-too-long-for-one-line-of-a-phone";
const nothing = () => undefined;
const history = workflowsNavigatorRuns.filter((run) => run.id === "run-retired").map((run) => ({ ...run, name: LONG }));
const run = { ...workflowAgentsViewRun, phases: [LONG], agents: workflowAgentsViewRun.agents.slice(0, 1).map((agent) => ({ ...agent, phase: LONG, model: `provider/${LONG}` })), steps: [], questions: [] };

mount(() => (
  <View class="self-start text-[16px] leading-[1.5]">
    <View testID="history" style={{ width: 300, height: 300 }}>
      <WorkflowsNavigator testID="nav" runs={history} saved={[]} titles={workflowsNavigatorTitles} selection={null} actionsAtRest={false} ownsHeader={false} touch
        onSelectRun={nothing} onSelectSaved={nothing} onRunSaved={nothing} onNew={nothing} />
    </View>
    <View testID="agents" style={{ width: 300, height: 400 }}>
      <WorkflowAgentsView testID="run" run={run} directory="/work/openchamber" fetchAgentDetail={async (_run, key) => ({ key, prompt: "", result: undefined })} openChildSession={nothing} />
    </View>
  </View>
));
