import { View } from "nsh";

import { StaticToolRow, type StaticToolDetails } from "../../src/ui/progressive-group";
import {
  PROGRESSIVE_DIRECTORY,
  progressiveActivity,
  progressiveGroupStates,
  type ProgressiveActivitySpec,
  type ProgressiveGroupState,
} from "../../src/ui/progressive-group.states";
import { probe } from "../probe";

const detailsFor = (state: ProgressiveGroupState): StaticToolDetails => {
  const spec = (id: string): ProgressiveActivitySpec | undefined => state.activities.find((entry) => entry.id === id);
  return {
    getToolFilePath: (activity) => spec(activity.id)?.filePath ?? null,
    getToolReadOffset: (activity) => spec(activity.id)?.offset,
    getToolShortDescription: (activity) => spec(activity.id)?.description ?? null,
    getToolSkillMetadata: () => ({}),
    isActivityRunning: (activity) => spec(activity.id)?.running === true,
    resolveSkillFilePath: (path) => path,
    openFile: (filePath, offset) => probe(`open:${state.id}:${filePath}:${offset ?? 0}`)(),
    openImage: (filePath) => probe(`image:${state.id}:${filePath}`)(),
  };
};

export function ProgressiveGroupFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {progressiveGroupStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <StaticToolRow
            testID={state.id}
            toolName={state.toolName}
            activities={state.activities.map((spec) => progressiveActivity(state.toolName, spec))}
            animateTailText={false}
            toolDetails={detailsFor(state)}
            currentDirectory={PROGRESSIVE_DIRECTORY}
          />
        </View>
      ))}
    </View>
  );
}
