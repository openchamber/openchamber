import { host, platform, signal, Text, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { NestedRepoResolutionStates } from "../../src/ui/nested-repo-resolution-states";
import {
  nestedRepoResolutionFrameHeight,
  nestedRepoResolutionLocale,
  nestedRepoResolutionRows,
} from "../../src/ui/nested-repo-resolution-states.states";
import { probe } from "../probe";

type Frame = (typeof nestedRepoResolutionRows)[number][number];

function ResolutionFrame({ id, width, height = nestedRepoResolutionFrameHeight, direction, props, footer }: Frame) {
  return (
    <View testID={`${id}-frame`} style={{ width, height, direction }}>
      <NestedRepoResolutionStates
        {...props}
        testID={id}
        onRetryDiscovery={probe(`${id}:retry`)}
        emptyStateFooter={footer ? (
          <Text testID={`${id}-footer`} class="mt-2 max-w-full text-center text-[12.5px] leading-[18px] text-muted-foreground">
            {t("gitView.empty.worktreeFeaturesUnavailable")}
          </Text>
        ) : undefined}
      />
    </View>
  );
}

export function NestedRepoResolutionStatesFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const ready = signal(false);
  void showLocale(nestedRepoResolutionLocale).then((loaded) => ready.set(loaded));

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      <If when={ready()}>
        {nestedRepoResolutionRows.map((row) => (
          <View class="flex-row gap-3">
            {row.map((state) => <ResolutionFrame {...state} />)}
          </View>
        ))}
      </If>
    </View>
  );
}
