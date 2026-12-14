import { useLayoutEffect } from "react";

import { BrowserFrame } from "@/components/browser/BrowserFrame";
import { PauseClock } from "@/components/ui/pause-clock";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/ar";

import { BROWSER_FRAME_HEIGHT, browserFrameStates } from "../../../src/ui/browser-frame.states";
import { Tagger } from "./tag";

function tagFrames(root: HTMLElement) {
  for (const { id } of browserFrameStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    frame?.querySelector("iframe")?.setAttribute("data-testid", id);
    const progress = frame?.querySelector('[role="progressbar"]');
    progress?.setAttribute("data-testid", `${id}-progress`);
    progress?.firstElementChild?.setAttribute("data-testid", `${id}-bar`);
  }
}

function FrameCases() {
  const { t } = useI18n();
  return (
    <div dir="ltr" className="flex flex-col items-start gap-3 bg-background p-4 text-foreground">
      <Tagger apply={tagFrames} />
      {browserFrameStates.map(({ id, width, direction, props, loaded }) => (
        <div
          key={id}
          dir={direction}
          data-testid={`${id}-frame`}
          className="relative"
          style={{ width, height: BROWSER_FRAME_HEIGHT }}
          onLoadCapture={loaded ? undefined : (event) => event.stopPropagation()}
        >
          <PauseClock paused>
            <BrowserFrame {...props} title={props.title ?? t("contextPanel.browser.frameTitle")} />
          </PauseClock>
        </div>
      ))}
    </div>
  );
}

export function BrowserFrameFixture() {
  useLayoutEffect(() => {
    useI18nStore.setState({ locale: "ar", dictionary: dict, loadingLocale: null });
  }, []);

  return (
    <I18nProvider>
      <FrameCases />
    </I18nProvider>
  );
}
