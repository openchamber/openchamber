import { host, platform, View } from "nsh";

import { WorkflowsNavigator } from "../../src/ui/workflows-navigator";
import {
  workflowsNavigatorRuns,
  workflowsNavigatorSaved,
  workflowsNavigatorStates,
  workflowsNavigatorTitles,
} from "../../src/ui/workflows-navigator.states";
import { probe } from "../probe";

const titles = workflowsNavigatorTitles;

export function WorkflowsNavigatorFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start flex-row flex-wrap items-start gap-3 bg-background p-4 text-foreground antialiased">
      {workflowsNavigatorStates.map(({ id, width, height, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, height, direction }}>
          <WorkflowsNavigator
            testID={id}
            runs={props.empty ? [] : workflowsNavigatorRuns}
            saved={props.empty ? [] : workflowsNavigatorSaved}
            titles={titles}
            selection={props.selection}
            actionsAtRest={props.actionsAtRest}
            ownsHeader={props.ownsHeader === true}
            touch={props.touch}
            onSelectRun={(runId) => probe(`${id}:run:${runId}`)()}
            onSelectSaved={(name) => probe(`${id}:saved:${name}`)()}
            onRunSaved={(workflow) => probe(`${id}:start:${workflow.name}`)()}
            onNew={probe(`${id}:new`)}
          />
        </View>
      ))}
    </View>
  );
}
