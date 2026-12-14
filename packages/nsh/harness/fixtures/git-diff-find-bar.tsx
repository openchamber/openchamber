import { batch, host, platform, signal, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { GitDiffFindBar } from "../../src/ui/git-diff-find-bar";
import {
  fixtureDiffFind, gitDiffFindBarFrameHeight, gitDiffFindBarLocale, gitDiffFindBarStates,
  type GitDiffFindBarState,
} from "../../src/ui/git-diff-find-bar.states";
import { probe } from "../probe";

function FindFrame({ state }: { state: GitDiffFindBarState }) {
  const { id, width, direction, props, hasTrigger } = state;
  const { find } = props;
  const open = signal(find.isOpen);
  const query = signal(find.query);
  const currentIndex = signal(find.currentIndex);
  const focusNonce = signal(props.focusNonce);
  const total = find.matches.length;
  const openBar = () => batch(() => {
    open.set(true);
    focusNonce.set(focusNonce() + 1);
  });
  const move = (offset: number, name: string) => {
    probe(`${id}:${name}`)();
    if (total > 0) currentIndex.set((currentIndex() + offset + total) % total);
  };
  const callbacks = {
    open: openBar,
    close: () => {
      probe(`${id}:close`)();
      open.set(false);
    },
    setQuery: (value: string) => {
      probe(`${id}:query:${value}`)();
      query.set(value);
    },
    next: () => move(1, "next"),
    previous: () => move(-1, "previous"),
    openWithQuery: (value: string) => {
      query.set(value);
      openBar();
    },
  };

  return (
    <View testID={`${id}-frame`} class="relative items-start" style={{ width, direction, height: gitDiffFindBarFrameHeight }}>
      {hasTrigger ? (
        <Button testID={`${id}-open`} variant="ghost" size="sm" label={t("diffFind.placeholder")} onPress={openBar} />
      ) : null}
      <GitDiffFindBar
        testID={id}
        find={fixtureDiffFind({ ...find, isOpen: open(), query: query(), currentIndex: currentIndex() }, callbacks)}
        focusNonce={focusNonce()}
      />
    </View>
  );
}

export function GitDiffFindBarFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(gitDiffFindBarLocale);
  return (
    <View testID="fixture" class="self-start items-start gap-2 bg-background p-4 text-foreground antialiased">
      {locale() === gitDiffFindBarLocale ? gitDiffFindBarStates.map((state) => <FindFrame state={state} />) : null}
    </View>
  );
}
