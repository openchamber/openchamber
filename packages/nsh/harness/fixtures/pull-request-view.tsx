import { host, platform, signal, View } from "nsh";

import { PullRequestView } from "../../src/ui/pull-request-view";
import { pullRequestViewFixtureState, pullRequestViewStates } from "../../src/ui/pull-request-view.states";
import { probe } from "../probe";

export function PullRequestViewFixture() {
  const selected = pullRequestViewStates.find(({ id }) => id === host.params.case);
  const { id, props, width, height, direction } = selected ?? pullRequestViewFixtureState();
  const directory = signal(props.gitDirectory);
  const nested = signal(props.nestedRepos);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start bg-background text-foreground">
      <View testID={`${id}-frame`} style={{ width, height, direction }}>
        <PullRequestView
          {...props}
          testID={id}
          gitDirectory={directory()}
          nestedRepos={nested()}
          ensureNestedRepos={(root, options) => {
            probe(`${id}:discover:${root}:${options.force}`)();
            nested.set(undefined);
          }}
          selectNestedRepo={(root, repository) => {
            probe(`${id}:select:${root}:${repository}`)();
            directory.set(repository);
          }}
        />
      </View>
    </View>
  );
}
