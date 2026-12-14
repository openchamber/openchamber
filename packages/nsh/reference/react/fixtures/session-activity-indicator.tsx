import { useLayoutEffect } from "react";

import { SessionActivityIndicator } from "@/components/session/SessionActivityIndicator";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict as ar } from "@/lib/i18n/messages/ar";
import { dict as en } from "@/lib/i18n/messages/en";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";

import { indicatorFixture as fixture, sessionActivityIndicatorStates } from "../../../src/ui/session-activity-indicator.states";

function tagIndicators() {
  const root = document.getElementById("fixture");
  if (!root) return;
  const tag = () => {
    const popup = document.querySelector('[data-slot="tooltip-content"][data-open]');
    for (const { id } of sessionActivityIndicatorStates) {
      const mark = root.querySelector(`[data-testid="${id}-frame"] > [data-session-activity-indicator]`);
      if (!mark) continue;
      mark.setAttribute("data-testid", id);
      const svg = mark.querySelector("svg");
      const glyph = svg?.querySelector("use")?.getAttribute("href");
      if (svg?.hasAttribute("data-spinner")) svg.setAttribute("data-testid", `${id}-spinner`);
      else if (glyph?.startsWith("#oc-")) svg?.setAttribute("data-testid", `${id}-${glyph.slice(4)}`);
      if (mark.hasAttribute("data-slot") && popup?.textContent === mark.getAttribute("aria-label")) {
        popup?.setAttribute("data-testid", `${id}-tooltip`);
      }
    }
  };
  tag();
  const observer = new MutationObserver(tag);
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-open", "aria-label"] });
  return () => observer.disconnect();
}

const controlStyle = { width: fixture.controlWidth, height: fixture.controlHeight, fontSize: 13, lineHeight: "20px" };

function FixtureRows() {
  const { t, locale } = useI18n();
  const animated = useSessionDisplayStore((state) => state.animatedActivityIndicators);
  useLayoutEffect(tagIndicators, []);

  return (
    <div
      dir="ltr"
      className="flex flex-col items-start bg-background text-foreground"
      style={{ gap: fixture.gap, paddingBlock: fixture.paddingBlock, paddingInline: fixture.paddingInline }}
    >
      {sessionActivityIndicatorStates.map(({ id, width, direction, props }) => (
        <div key={id} dir={direction} data-testid={`${id}-frame`} className="flex items-center" style={{ width }}>
          <SessionActivityIndicator {...props} />
        </div>
      ))}
      <button
        type="button"
        className="bg-muted text-foreground"
        style={controlStyle}
        data-testid={fixture.animation}
        aria-pressed={animated}
        onClick={() => useSessionDisplayStore.getState().setAnimatedActivityIndicators(!animated)}
      >
        {t(fixture.animationKey)}
      </button>
      <button
        type="button"
        className="bg-muted text-foreground"
        style={controlStyle}
        data-testid={locale === "ar" ? fixture.translated : fixture.language}
        onClick={() => useI18nStore.setState({ locale: "ar", dictionary: ar })}
      >
        {t(fixture.languageKey)}
      </button>
    </div>
  );
}

export function SessionActivityIndicatorFixture() {
  useLayoutEffect(() => {
    const { animatedActivityIndicators } = useSessionDisplayStore.getState();
    const { locale, dictionary } = useI18nStore.getState();
    useSessionDisplayStore.setState({ animatedActivityIndicators: false });
    useI18nStore.setState({ locale: "en", dictionary: en });
    return () => {
      useSessionDisplayStore.setState({ animatedActivityIndicators });
      useI18nStore.setState({ locale, dictionary });
    };
  }, []);

  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <FixtureRows />
      </TooltipProvider>
    </I18nProvider>
  );
}
