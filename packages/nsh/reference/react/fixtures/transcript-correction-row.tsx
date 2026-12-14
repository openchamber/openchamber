import { useLayoutEffect, useState } from "react";

import { TranscriptCorrectionRow } from "@/components/sections/openchamber/TranscriptCorrectionRow";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useConfigStore } from "@/stores/useConfigStore";
import { useSmallModelStore } from "@/stores/useSmallModelStore";

import { transcriptCorrectionRowStates, type TranscriptCorrectionRowState } from "../../../src/ui/transcript-correction-row.states";

function tagControls(id: string) {
  const fixture = document.getElementById("fixture");
  const frame = fixture?.querySelector(`[data-testid="${id}-frame"]`);
  if (!fixture || !frame) return;
  frame.querySelector('[role="button"][aria-pressed]')?.setAttribute("data-testid", id);
  frame.querySelector('[role="checkbox"]')?.setAttribute("data-testid", `${id}-checkbox`);
  frame.querySelector('button[aria-expanded]')?.setAttribute("data-testid", `${id}-info`);
  frame.querySelector("p > button")?.setAttribute("data-testid", `${id}-model`);

  const tooltip = document.querySelector('[data-slot="tooltip-content"]');
  if (!tooltip) return;
  tooltip.setAttribute("data-testid", `${id}-hint`);
  let portal = tooltip;
  while (portal.parentElement && portal.parentElement !== document.body && portal.parentElement !== fixture) {
    portal = portal.parentElement;
  }
  if (portal.parentElement === document.body) fixture.append(portal);
}

export function TranscriptCorrectionRowFixture() {
  const name = new URLSearchParams(location.search).get("unit");
  const state: TranscriptCorrectionRowState = transcriptCorrectionRowStates.find(({ id }) => id === name)
    ?? transcriptCorrectionRowStates[0];
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    useConfigStore.setState({
      sttCorrectTranscript: state.props.sttCorrectTranscript,
      setSttCorrectTranscript: (checked) => useConfigStore.setState({ sttCorrectTranscript: checked }),
    });
    useSmallModelStore.setState({
      byKey: state.props.smallModel === undefined ? {} : {
        [`${getRuntimeKey()}::__global__`]: { availability: state.props.smallModel, fetchedAt: Date.now() },
      },
      ensureFresh: async () => {},
    });
    if (useI18nStore.getState().locale === state.locale) {
      setReady(true);
    } else {
      void useI18nStore.getState().setLocale(state.locale).then(setReady);
    }
    const tag = () => tagControls(state.id);
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [state]);

  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <div dir="ltr" style={{ display: "flex", padding: "144px 16px 16px" }}>
          {ready ? (
            <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <TranscriptCorrectionRow />
            </div>
          ) : null}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
