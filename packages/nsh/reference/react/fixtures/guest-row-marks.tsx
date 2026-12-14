import { useLayoutEffect, useState } from "react";
import { Popover } from "@base-ui/react/popover";

import { GuestRowMarkIcon, GuestRowMarkLines, GuestRowMarks } from "@/components/session/sidebar/sessions/GuestRowMarks";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { guestRowMarksLocale, guestRowMarksStates } from "../../../src/ui/guest-row-marks.states";

function tagFrame(frame: HTMLDivElement | null, id: string) {
  frame?.querySelector(":scope > svg")?.setAttribute("data-testid", `${id}-icon`);
  frame?.querySelectorAll<HTMLElement>("[data-guest-mark], [data-guest-mark-line]").forEach((node) => {
    node.dataset.testid = `${id}-${node.dataset.guestMark ?? node.dataset.guestMarkLine}`;
  });
}

function Marks() {
  const { locale, setLocale } = useI18n();
  const [opened, setOpened] = useState<string | null>(null);

  useLayoutEffect(() => {
    if (locale !== guestRowMarksLocale) setLocale(guestRowMarksLocale);
  }, [locale, setLocale]);

  useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const tagPopups = () => {
      const triggers = [...root.querySelectorAll<HTMLElement>("[data-guest-mark][data-popup-open]")];
      for (const popup of root.querySelectorAll<HTMLElement>('[data-slot="tooltip-content"]')) {
        const trigger = triggers.find((node) => node.getAttribute("aria-label") === popup.textContent);
        if (trigger) popup.dataset.testid = `${trigger.dataset.testid}-tooltip`;
      }
    };
    const observer = new MutationObserver(tagPopups);
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-popup-open"] });
    return () => observer.disconnect();
  }, []);

  if (locale !== guestRowMarksLocale) return null;
  return (
    <TooltipProvider delayDuration={300}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: "56px 16px 16px 144px" }}>
        {guestRowMarksStates.map((state) => (
          <div
            key={state.id}
            dir={state.direction}
            data-testid={state.id}
            ref={(frame) => tagFrame(frame, state.id)}
            style={{ position: "relative", width: state.width, minHeight: 12 }}
          >
            {state.kind === "icon" ? (
              <GuestRowMarkIcon mark={state.mark} className={state.className} />
            ) : state.kind === "lines" ? (
              <GuestRowMarkLines marks={state.marks} />
            ) : (
              <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <GuestRowMarks marks={state.marks} onOpen={(mark) => setOpened(`${state.id}-opened-${mark.guestId}`)} />
              </div>
            )}
            {opened?.startsWith(`${state.id}-opened-`) ? (
              <div data-testid={opened} style={{ position: "absolute", insetInlineEnd: 0, top: 0, width: 4, height: 4 }} />
            ) : null}
          </div>
        ))}
      </div>
    </TooltipProvider>
  );
}

export function GuestRowMarksFixture() {
  return (
    <I18nProvider>
      <Popover.Root>
        <Popover.Portal keepMounted container={document.getElementById("fixture")}>
          <Marks />
        </Popover.Portal>
      </Popover.Root>
    </I18nProvider>
  );
}
