import { View } from "nsh";

import { WorkStatusPresence } from "../../src/ui/work-status-presence";
import { WorkStatusPrimaryGroup } from "../../src/ui/work-status-primary-group";
import {
  PRIMARY_GROUP_COST_SETTINGS,
  primaryGroupCostRollup,
  primaryGroupDirectory,
  primaryGroupPrSummary,
  workStatusPrimaryGroupStates,
} from "../../src/ui/work-status-primary-group.states";
import { probe } from "../probe";

export function WorkStatusPrimaryGroupFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {workStatusPrimaryGroupStates.map((state) => (
        <View testID={state.id} style={{ width: state.width, direction: state.direction }}>
          <WorkStatusPresence.Provider value={(_section, present) => probe(`${state.id}:presence:${present}`)()}><WorkStatusPrimaryGroup
            testID={state.id}
            sessionId={state.sessionId}
            directory={primaryGroupDirectory(state)}
            goalRow={null}
            showSession={state.showSession}
            showRepository={state.showRepository}
            sessionMessages={state.messages}
            gitStatus={state.gitStatus}
            gitDirectory={state.gitDirectory}
            spaceName={state.spaceName}
            machineMark={state.machineName === undefined ? null : { name: state.machineName }}
            prSummary={state.pr ? primaryGroupPrSummary(state.pr) : null}
            costRollup={state.cost ? primaryGroupCostRollup(state.cost) : undefined}
            costSettings={PRIMARY_GROUP_COST_SETTINGS}
            mobile={state.mobile ? { openChanges: probe(`${state.id}:mobile-changes`) } : null}
            openTrackerItem={(url, directory) => probe(`${state.id}:tracker:${url}:${directory}`)()}
            leaveWorkStatus={probe(`${state.id}:leave`)}
            children={({ session, repository }) => (
              <View class="w-full gap-7">
                {session}
                {repository}
              </View>
            )}
          /></WorkStatusPresence.Provider>
        </View>
      ))}
    </View>
  );
}
