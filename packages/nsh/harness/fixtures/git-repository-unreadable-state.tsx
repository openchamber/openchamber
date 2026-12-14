import { cleanup, host, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { GitRepositoryUnreadableState } from "../../src/ui/git-repository-unreadable-state";
import {
  gitRepositoryUnreadableStateLayout,
  gitRepositoryUnreadableStateLocale,
  gitRepositoryUnreadableStateStates,
} from "../../src/ui/git-repository-unreadable-state.states";
import { probe } from "../probe";

export function GitRepositoryUnreadableStateFixture() {
  const { width, height, padding, gap } = gitRepositoryUnreadableStateLayout;
  void showLocale(gitRepositoryUnreadableStateLocale);

  const recheckRepository = (directory: string) => {
    probe(`retry:${directory}`)();
    return new Promise<boolean>((resolve) => {
      finishRetry = resolve;
    });
  };
  let finishRetry: ((readable: boolean) => void) | undefined;
  cleanup(host.on("git-repository-unreadable-state:finish", () => {
    finishRetry?.(false);
    finishRetry = undefined;
  }));

  return (
    <If when={locale() === gitRepositoryUnreadableStateLocale}>
      <View testID="fixture" class="self-start flex-row flex-wrap items-start bg-background text-foreground antialiased" style={{ width, padding, gap }}>
        {gitRepositoryUnreadableStateStates.map(({ id, width, direction, props, retrying }) => (
          <View testID={`${id}-frame`} style={{ width, height, direction }}>
            <GitRepositoryUnreadableState testID={id} {...props} retrying={retrying} recheckRepository={recheckRepository} />
          </View>
        ))}
      </View>
    </If>
  );
}
