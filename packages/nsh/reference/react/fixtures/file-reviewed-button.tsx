import { useLayoutEffect, useRef, useState } from "react";

import { DelegatedTooltip } from "@/components/ui/row-tooltip";
import { TooltipProvider } from "@/components/ui/tooltip";
import { FileReviewedButton } from "@/components/views/FileReviewedButton";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";

import { fileReviewedButtonStates } from "../../../src/ui/file-reviewed-button.states";
import type { FileReviewedButtonState } from "../../../src/ui/file-reviewed-button.states";

function tagTooltips() {
  const fixture = document.getElementById("fixture");
  if (!fixture) return;
  const tag = () => {
    for (const popup of document.querySelectorAll<HTMLElement>('[data-slot="tooltip-content"]:not([data-testid])')) {
      const button = fixture.querySelector<HTMLButtonElement>('[data-slot="tooltip-trigger"][data-popup-open] button')
        ?? fixture.querySelector<HTMLButtonElement>('button[data-row-tooltip]:hover, button[data-row-tooltip]:focus-visible');
      if (!button?.dataset.testid) continue;
      popup.setAttribute("data-testid", `${button.dataset.testid}-tooltip`);
      popup.dir = button.closest("[dir]")?.getAttribute("dir") ?? "ltr";
    }
  };
  const observer = new MutationObserver(tag);
  observer.observe(document.body, { childList: true, subtree: true });
  tag();
  return () => observer.disconnect();
}

function ReviewFrame({ id, direction, width, props }: FileReviewedButtonState) {
  const frame = useRef<HTMLDivElement>(null);
  const [reviewed, setReviewed] = useState(props.reviewed);
  useLayoutEffect(() => {
    frame.current?.querySelector("button")?.setAttribute("data-testid", id);
  }, [id]);
  return (
    <div ref={frame} data-testid={`${id}-frame`} dir={direction} style={{ display: "flex", alignItems: "flex-start", width }}>
      <FileReviewedButton {...props} reviewed={reviewed} onToggle={() => setReviewed((previous) => !previous)} />
      {props.rowTooltip && <DelegatedTooltip containerRef={frame} />}
    </div>
  );
}

export function FileReviewedButtonFixture() {
  useLayoutEffect(() => {
    useI18nStore.setState({ locale: "ar", dictionary: arabic });
    const previousDirection = document.body.dir;
    document.body.dir = "ltr";
    const stopTagging = tagTooltips();
    return () => {
      stopTagging?.();
      document.body.dir = previousDirection;
    };
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <div dir="ltr" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: "48px 48px 16px" }}>
          {fileReviewedButtonStates.map((state) => <ReviewFrame key={state.id} {...state} />)}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
