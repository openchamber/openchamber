import { host, platform, signal, Text, View } from "nsh";

import { probe } from "../probe";
import { FadeInDisabledProvider, FadeInOnReveal } from "../../src/ui/fade-in-on-reveal";
import { fadeInOnRevealStates } from "../../src/ui/fade-in-on-reveal.states";

export function FadeInOnRevealFixture() {
  const revealed = signal(host.params.revealOnPress !== "true");
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {revealed() ? null : <View testID="reveal" role="button" class="size-5" onPress={() => revealed.set(true)} />}
      {!revealed() ? null : fadeInOnRevealStates.map(({ id, width, direction, props, text, disabled, outerDisabled }) => {
        const reveal = () => (
          <FadeInOnReveal {...props}>
            {text === null ? null : (
              <Text testID={`${id}-text`} class="w-full bg-muted text-start text-[14px] leading-5">{text}</Text>
            )}
          </FadeInOnReveal>
        );
        const content = () => disabled === undefined ? reveal() : (
          <FadeInDisabledProvider disabled={disabled}>{reveal()}</FadeInDisabledProvider>
        );
        return (
          <View testID={id} class="min-h-5" style={{ width, direction }}>
            {outerDisabled === undefined ? content() : (
              <FadeInDisabledProvider disabled={outerDisabled}>{content()}</FadeInDisabledProvider>
            )}
          </View>
        );
      })}
    </View>
  );
}
