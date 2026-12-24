import { host, platform, signal, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { GitEmptyState } from "../../src/ui/git-empty-state";
import { gitEmptyStateLocale, gitEmptyStateStates, type GitEmptyStateState } from "../../src/ui/git-empty-state.states";
import { probe } from "../probe";

function Frame({ state }: { state: GitEmptyStateState }) {
  const { id, width, direction, props } = state;
  const opened = signal(false);
  const recordPress = probe(`${id}:onOpenStashes`);
  const onOpenStashes = props.onOpenStashes && (() => {
    recordPress();
    opened.set(true);
  });
  const description = host.params.customLine === "true" ? "لا شيء للإيداع. لنستمتع بالهدوء ما دام." : t("gitView.empty.cleanDescription");

  return (
    <View testID={`${id}-frame`} class="relative" style={{ width, direction }}>
      <GitEmptyState testID={id} onOpenStashes={onOpenStashes} description={description} />
      <If when={opened()}>
        <View testID={`${id}-opened`} class="absolute start-0 top-0 size-1 bg-foreground" />
      </If>
    </View>
  );
}

export function GitEmptyStateFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  void showLocale(gitEmptyStateLocale);

  return (
    <If when={locale() === gitEmptyStateLocale}>
      <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
        {gitEmptyStateStates.map((state) => <Frame state={state} />)}
      </View>
    </If>
  );
}
