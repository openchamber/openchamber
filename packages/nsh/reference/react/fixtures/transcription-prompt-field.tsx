import { useLayoutEffect, useState } from "react";

import { TranscriptionPromptField } from "@/components/sections/openchamber/TranscriptionPromptField";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { dict as english } from "@/lib/i18n/messages/en";
import { setTranscriptionPrompt, useTranscriptionPromptStore } from "@/stores/useTranscriptionPromptStore";

import { transcriptionPromptFieldStates, type TranscriptionPromptFieldState } from "../../../src/ui/transcription-prompt-field.states";

function tag(root: HTMLElement) {
  let openHintId: string | undefined;
  for (const { id } of transcriptionPromptFieldStates) {
    const section = root.querySelector(`[data-testid="${id}-frame"] [data-settings-item="voice.stt-prompt"]`);
    const input = section?.querySelector("textarea");
    const hint = section?.querySelector('[data-slot="tooltip-trigger"]');
    section?.setAttribute("data-testid", `${id}-section`);
    input?.closest(".group\\/textarea")?.setAttribute("data-testid", id);
    input?.setAttribute("data-testid", `${id}-field`);
    section?.querySelector('[role="separator"]')?.setAttribute("data-testid", `${id}-resize`);
    hint?.setAttribute("data-testid", `${id}-section-info`);
    if (hint?.getAttribute("aria-expanded") === "true") openHintId = `${id}-section-info-tooltip`;
  }
  for (const popup of document.querySelectorAll('[data-slot="tooltip-content"]')) {
    if (openHintId && popup.hasAttribute("data-open")) popup.setAttribute("data-testid", openHintId);
    else popup.removeAttribute("data-testid");
  }
}

function tagPortals() {
  const root = document.getElementById("fixture");
  if (!root) return () => undefined;
  const observer = new MutationObserver(() => tag(root));
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["aria-expanded", "data-open"],
  });
  return () => observer.disconnect();
}

function Fixture({ language }: { language: TranscriptionPromptFieldState["locale"] }) {
  const states = transcriptionPromptFieldStates.filter((state) => state.locale === language);
  const initialPrompt = states[0]?.props.sttPrompt ?? "";
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const { locale, dictionary } = useI18nStore.getState();
    const previousPrompt = useTranscriptionPromptStore.getState();
    useI18nStore.setState({ locale: language, dictionary: language === "ar" ? arabic : english });
    setTranscriptionPrompt(initialPrompt);
    setReady(true);
    const disconnect = tagPortals();
    return () => {
      disconnect();
      useI18nStore.setState({ locale, dictionary });
      useTranscriptionPromptStore.setState(previousPrompt);
    };
  }, [initialPrompt, language]);
  return ready ? (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {states.map(({ id, width, direction }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <TranscriptionPromptField />
          </div>
        ))}
      </div>
    </I18nProvider>
  ) : null;
}

export function TranscriptionPromptFieldFixture() {
  return <Fixture language="en" />;
}

export function TranscriptionPromptFieldRtlFixture() {
  return <Fixture language="ar" />;
}
