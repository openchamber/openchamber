import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { BackgroundWorkButton } from "@/components/chat/components/BackgroundWorkButton";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";
import { useUIStore } from "@/stores/useUIStore";

import { backgroundWorkButtonStates } from "../../../src/ui/background-work-button.states";
import type { BackgroundWorkButtonState } from "../../../src/ui/background-work-button.states";
import { Tag } from "./tag";

function TagTooltips() {
  useLayoutEffect(() => {
    const tag = () => {
      const buttons = [...document.querySelectorAll<HTMLButtonElement>("#fixture button[data-popup-open][data-testid]")];
      for (const popup of document.querySelectorAll<HTMLElement>('[data-slot="tooltip-content"]')) {
        if (!popup.hasAttribute("data-open")) {
          delete popup.dataset.testid;
          continue;
        }
        if (buttons.length === 1) popup.dataset.testid = `${buttons[0].dataset.testid}-tooltip`;
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-popup-open", "data-open", "data-closed"],
    });
    tag();
    return () => observer.disconnect();
  }, []);
  return null;
}

function WorkButtonCase({ state, interactive }: { state: BackgroundWorkButtonState; interactive: boolean }) {
  const { id, width, direction, className, binding, disabled, focused } = state;
  const frame = useRef<HTMLFieldSetElement>(null);
  const [pressed, setPressed] = useState(false);
  const enter = () => {
    useUIStore.setState({ shortcutOverrides: binding ? { background_session_work: binding } : {} });
  };

  useEffect(() => {
    if (!interactive && focused && document.activeElement === document.body) {
      frame.current?.querySelector("button")?.focus({ preventScroll: true });
    }
  }, [focused, interactive]);

  return (
    <fieldset
      ref={frame}
      data-testid={`${id}-frame`}
      dir={direction}
      disabled={disabled}
      style={{ position: "relative", display: "flex", justifyContent: "center", alignItems: "center", width, minInlineSize: 0 }}
      onMouseEnter={enter}
      onFocusCapture={enter}
    >
      <Tag id={id}>
        <BackgroundWorkButton className={className} onClick={() => setPressed(true)} />
      </Tag>
      {pressed ? <span data-testid={`${id}-pressed`} style={{ position: "absolute", top: 0, insetInlineStart: 0, width: 4, height: 4 }} /> : null}
    </fieldset>
  );
}

export function BackgroundWorkButtonFixture() {
  const params = new URLSearchParams(location.search);
  const interactive = params.get("interactive") === "true";
  const translated = params.get("locale") !== "en";
  const requested = backgroundWorkButtonStates.find((state) => state.id === params.get("unit"));
  const states = requested ? [requested] : backgroundWorkButtonStates;
  useLayoutEffect(() => {
    const { locale, dictionary } = useI18nStore.getState();
    const { shortcutOverrides } = useUIStore.getState();
    if (translated) useI18nStore.setState({ locale: "fr", dictionary: french });
    return () => {
      useI18nStore.setState({ locale, dictionary });
      useUIStore.setState({ shortcutOverrides });
    };
  }, [translated]);

  return (
    <I18nProvider>
      <TagTooltips />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 48, padding: 64 }}>
        {states.map((state) => <WorkButtonCase key={state.id} state={state} interactive={interactive} />)}
      </div>
    </I18nProvider>
  );
}
