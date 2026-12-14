import { FadeInDisabledProvider, FadeInOnReveal } from "@/components/chat/message/FadeInOnReveal";

import { fadeInOnRevealStates } from "../../../src/ui/fade-in-on-reveal.states";

export function FadeInOnRevealFixture() {
  return (
    <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground antialiased">
      {fadeInOnRevealStates.map(({ id, width, direction, props, text, disabled, outerDisabled }) => {
        const reveal = (
          <FadeInOnReveal {...props}>
            {text === null ? null : (
              <div data-testid={`${id}-text`} className="w-full bg-muted text-start text-[14px] leading-5">{text}</div>
            )}
          </FadeInOnReveal>
        );
        const content = disabled === undefined ? reveal : (
          <FadeInDisabledProvider disabled={disabled}>{reveal}</FadeInDisabledProvider>
        );
        return (
          <div key={id} data-testid={id} className="min-h-5" dir={direction} style={{ width }}>
            {outerDisabled === undefined ? content : (
              <FadeInDisabledProvider disabled={outerDisabled}>{content}</FadeInDisabledProvider>
            )}
          </div>
        );
      })}
    </div>
  );
}
