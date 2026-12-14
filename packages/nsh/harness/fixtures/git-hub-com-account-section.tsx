import { View } from "nsh";

import { GitHubComAccountSection } from "../../src/ui/git-hub-com-account-section";
import { gitHubComAccountSectionStates, gitHubFixtureStatus } from "../../src/ui/git-hub-com-account-section.states";
import { probe } from "../probe";

export function GitHubComAccountSectionFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {gitHubComAccountSectionStates.map(({ id, width, direction }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <GitHubComAccountSection
            testID={id}
            authEntry={{ status: gitHubFixtureStatus, isLoading: false, hasChecked: true }}
            refreshStatus={async () => probe(`${id}:refresh`)()}
            openExternalUrl={async (url) => probe(`${id}:open:${url}`)()}
          />
        </View>
      ))}
    </View>
  );
}
