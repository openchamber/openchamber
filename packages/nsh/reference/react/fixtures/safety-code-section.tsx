import { useLayoutEffect, useRef } from "react";

import { SafetyCodeSection } from "@/components/sections/account/storage/SafetyCodeSection";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";

import { safetyCodeFeedbackId, safetyCodeFixtureLocale, safetyCodeSectionColumns, safetyCodeSectionStates } from "../../../src/ui/safety-code-section.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id, props } of safetyCodeSectionStates) {
    const section = root.querySelector(`[data-testid="${id}-frame"] > div`);
    section?.setAttribute("data-testid", id);
    section?.querySelector("img")?.setAttribute("data-testid", `${id}-qr`);
    section?.querySelector("button")?.setAttribute("data-testid", `${id}-copy`);
    section?.querySelector("button > svg")?.setAttribute("data-testid", `${id}-copy-icon`);
    if (props.code) section?.querySelector("span[dir=ltr]")?.setAttribute("data-testid", `${id}-code`);
    section?.querySelector(":scope > p")?.setAttribute("data-testid", `${id}-description`);
  }
  const toast = root.querySelector("[data-sonner-toast]");
  toast?.setAttribute("data-testid", safetyCodeFeedbackId);
  toast?.querySelector("[data-title]")?.setAttribute("data-testid", `${safetyCodeFeedbackId}-title`);
  toast?.querySelector("[data-icon]")?.setAttribute("data-testid", `${safetyCodeFeedbackId}-icon`);
  toast?.querySelector("[data-close-button]")?.setAttribute("data-testid", `${safetyCodeFeedbackId}-close`);
  toast?.querySelector("[data-action]")?.setAttribute("data-testid", `${safetyCodeFeedbackId}-action`);
}

export function SafetyCodeSectionFixture() {
  const failCopy = useRef(false);
  const locale = useI18nStore((state) => state.locale);
  useLayoutEffect(() => {
    const { locale, dictionary } = useI18nStore.getState();
    useI18nStore.setState({ locale: safetyCodeFixtureLocale, dictionary: french });

    const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    const execCommand = document.execCommand;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        async writeText() {
          if (failCopy.current) throw new DOMException("Clipboard access denied", "NotAllowedError");
        },
      },
    });
    document.execCommand = (command, ...args) => {
      if (command !== "copy") return execCommand.call(document, command, ...args);
      const copied = !failCopy.current;
      failCopy.current = false;
      return copied;
    };
    return () => {
      useI18nStore.setState({ locale, dictionary });
      if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
      else Reflect.deleteProperty(navigator, "clipboard");
      document.execCommand = execCommand;
    };
  }, []);

  if (locale !== safetyCodeFixtureLocale) return null;
  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div
        className="flex items-start gap-3 bg-background p-4 text-foreground antialiased"
        onClickCapture={(event) => {
          const target = event.target;
          failCopy.current = target instanceof Element && target.closest("[data-copy-fails]") !== null;
        }}
      >
        {safetyCodeSectionColumns.map((column) => (
          <div key={column[0]?.id} className="flex flex-col items-start gap-3">
            {column.map(({ id, width, direction, props, copyFails }) => (
              <div key={id} dir={direction} data-testid={`${id}-frame`} data-copy-fails={copyFails ? "" : undefined} style={{ width }}>
                <SafetyCodeSection {...props} />
              </div>
            ))}
          </div>
        ))}
      </div>
      <Toaster />
    </I18nProvider>
  );
}
