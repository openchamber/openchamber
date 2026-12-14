import { host, platform, signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { DiffFindBar } from "../../src/ui/diff-find-bar";
import { diffFindBarLocale, diffFindBarStates } from "../../src/ui/diff-find-bar.states";
import type { DiffFindBarState } from "../../src/ui/diff-find-bar.states";
import { probe } from "../probe";

function FindFrame({ state }: { state: DiffFindBarState }) {
  const { id, width, direction, props, canRefocus } = state;
  const query = signal(props.query);
  const currentIndex = signal(props.currentIndex);
  const open = signal(true);
  const focusNonce = signal(props.focusNonce);
  const move = (offset: number, action: string) => {
    probe(`${id}:${action}`)();
    if (props.total > 0) currentIndex.set((currentIndex() + offset + props.total) % props.total);
  };
  return (
    <View testID={`${id}-frame`} class="relative" style={{ width, height: canRefocus ? 82 : 58, direction }}>
      {open() ? (
        <DiffFindBar
          {...props}
          testID={id}
          query={query()}
          currentIndex={currentIndex()}
          focusNonce={focusNonce()}
          onQueryChange={(value) => {
            probe(`${id}:query:${value}`)();
            query.set(value);
          }}
          onNext={() => move(1, "next")}
          onPrevious={() => move(-1, "previous")}
          onClose={() => {
            probe(`${id}:close`)();
            open.set(false);
          }}
        />
      ) : null}
      {canRefocus ? (
        <Button
          testID={`${id}-request`}
          variant="ghost"
          size="sm"
          class="absolute bottom-0 start-0 bg-transparent"
          accessibilityLabel={t("diffFind.placeholder")}
          onPress={() => focusNonce.set((focusNonce() ?? 0) + 1)}
        />
      ) : null}
    </View>
  );
}

export function DiffFindBarFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const english = host.params.locale === "en";
  const ready = signal(english);
  if (!english) void showLocale(diffFindBarLocale).then((loaded) => ready.set(loaded));
  return (
    <View testID="fixture" class="self-start items-start gap-1 bg-background p-4 text-foreground">
      {ready() ? diffFindBarStates.map((state) => <FindFrame state={state} />) : null}
    </View>
  );
}
