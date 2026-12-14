import { View } from "nsh";

import { AboutReleaseNotes } from "../../src/ui/about-release-notes";
import { aboutReleaseNotesStates, describeVersion } from "../../src/ui/about-release-notes.states";

export function AboutReleaseNotesFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {aboutReleaseNotesStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <AboutReleaseNotes
            testID={state.id}
            version={state.version}
            since={state.since}
            owner={state.owner}
            describeVersion={describeVersion}
            fetchReleaseNotes={async () => (state.releases ? [...state.releases] : null)}
          />
        </View>
      ))}
    </View>
  );
}
