import { computed, host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { DEFAULT_PULL_REQUEST_FILTER, PullRequestFilterButton } from "../../src/ui/pull-request-filter-button";
import { fixtureComparison, fixtureFilterChoices, pullRequestFilterFrames } from "../../src/ui/pull-request-filter-button.states";
import { probe } from "../probe";

function FilterFrame({ frame }: { frame: ReturnType<typeof pullRequestFilterFrames>[number] }) {
  const filter = signal({ ...DEFAULT_PULL_REQUEST_FILTER, ...frame.filter });
  const setFilter = (next: ReturnType<typeof filter>) => {
    probe(frame.id)();
    probe(`${frame.id}:${JSON.stringify(next)}`)();
    filter.set(next);
  };
  const comparison = computed(() => fixtureComparison(frame, filter(), setFilter));
  const choices = computed(() => fixtureFilterChoices(frame.data, filter()));
  return (
    <View testID={`${frame.id}-frame`} class="items-end" style={{ width: frame.width, direction: frame.direction }}>
      <PullRequestFilterButton
        comparison={comparison()}
        filterChoices={choices()}
        defaultOpen={frame.open}
        mobile={frame.mobile}
        positionerClassName={frame.positionerClassName}
        testID={frame.id}
      />
    </View>
  );
}

export function PullRequestFilterButtonFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const frames = pullRequestFilterFrames(String(host.params.state ?? ""));
  const locale = frames.length === 1 ? frames[0]?.locale : undefined;
  const ready = signal(!locale);
  if (locale) void showLocale(locale).then(() => ready.set(true));
  return (
    <>
      {ready() && (
        <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
          {frames.map((frame) => <FilterFrame frame={frame} />)}
        </View>
      )}
    </>
  );
}
