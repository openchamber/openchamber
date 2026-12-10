import { host, signal, Text, View } from "nsh";

import { LongErrorText } from "../../src/ui/long-error-text";
import { longErrorTextStates } from "../../src/ui/long-error-text.states";

function ErrorCase(props: { id: string; text: string; defaultExpanded?: boolean }) {
  return (
    <LongErrorText
      testID={props.id}
      text={props.text}
      defaultExpanded={props.defaultExpanded}
      buttonMarginClass="ms-[14px]"
      renderText={(text) => (
        <View testID={`${props.id}-text`} class="w-full mt-1 ps-[22px]">
          <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{text}</Text>
        </View>
      )}
    />
  );
}

export function LongErrorTextFixture() {
  if (host.params.live === "true") {
    const first = longErrorTextStates.find(({ id }) => id === "chars-1001-collapsed")!;
    const second = longErrorTextStates.find(({ id }) => id === "six-lines")!;
    const replaced = signal(false);
    return (
      <View class="w-[396px] px-4 bg-background antialiased">
        <ErrorCase id="live" text={replaced() ? second.text : first.text} />
        <View testID="replace-error" role="button" accessibilityLabel="Replace error" class="h-8"
          onPress={() => replaced.set(!replaced())} />
      </View>
    );
  }

  return (
    <View testID="fixture" class="self-start shrink-0 w-[1244px] grid grid-cols-3 items-start gap-3 p-4 bg-background antialiased">
      {longErrorTextStates.map(({ id, text }) => (
        <View class={`w-[396px] px-4 ${id === "scroll-cap" ? "col-start-3 row-[2/4]" : ""}`}>
          <ErrorCase id={id} text={text} defaultExpanded={id === "chars-1001-expanded" || id === "scroll-cap"} />
        </View>
      ))}
    </View>
  );
}
