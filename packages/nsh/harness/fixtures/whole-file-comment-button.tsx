import { cleanup, host, platform, signal, View } from "nsh";

import { applyLocale, locale, showLocale } from "../../src/lib/i18n";
import { WholeFileCommentButton } from "../../src/ui/whole-file-comment-button";
import { wholeFileCommentButtonLocale, wholeFileCommentButtonStates } from "../../src/ui/whole-file-comment-button.states";
import type { WholeFileCommentButtonState } from "../../src/ui/whole-file-comment-button.states";
import { probe } from "../probe";

function State(props: { state: WholeFileCommentButtonState }) {
  const { id, width, direction, props: initial } = props.state;
  const active = signal(initial.active);
  const onClick = probe(`${id}:onClick`);
  return (
    <View
      testID={`${id}-frame`}
      class="flex-row"
      style={{ width, direction }}
      focusable={false}
      onFocusIn={probe(`${id}:focusIn`)}
      onPress={probe(`${id}:parentPress`)}
    >
      <WholeFileCommentButton
        testID={id}
        active={active()}
        onClick={() => {
          onClick();
          active.set(!active());
        }}
      />
    </View>
  );
}

export function WholeFileCommentButtonFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const previous = locale();
  void showLocale(wholeFileCommentButtonLocale);
  cleanup(() => applyLocale(previous));
  return (
    <View testID="fixture" class="self-start items-start gap-10 bg-background p-4 text-foreground">
      {locale() === wholeFileCommentButtonLocale
        ? wholeFileCommentButtonStates.map((state) => <State state={state} />)
        : null}
    </View>
  );
}
