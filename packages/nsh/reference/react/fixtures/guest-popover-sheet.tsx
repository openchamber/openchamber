import { useLayoutEffect, useRef, useState } from "react";

import { GuestPopoverSheet } from "@/components/layout/GuestPopoverSheet";
import { I18nProvider } from "@/lib/i18n";

import { guestPopoverSheetState } from "../../../src/ui/guest-popover-sheet.states";
import { Tagger } from "./tag";

const actionClass = "flex h-8 w-fit self-start items-center justify-center px-2 text-[16px] leading-[24px]";

export function GuestPopoverSheetFixture() {
  const query = new URLSearchParams(location.search);
  const state = guestPopoverSheetState(query.get("state") ?? (location.hash.slice(1) || query.get("unit")));
  const ownerFrame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(state.open);
  const [blocked, setBlocked] = useState(state.owner === "blocked");
  const [hostDialog, setHostDialog] = useState(false);

  useLayoutEffect(() => setReady(true), []);

  return (
    <I18nProvider>
      <div dir={state.direction} data-testid={`${state.id}-frame`} className="flex h-dvh w-screen flex-col">
        <div id="mobile-overlay-root" />
        {state.owner !== "missing" ? (
          <iframe ref={ownerFrame} tabIndex={-1} aria-hidden={blocked || undefined} className="pointer-events-none absolute size-px border-0 opacity-0" title="Extension host" />
        ) : null}
        {hostDialog ? <div role="dialog" aria-modal="true" aria-label="Host dialog" className="absolute size-px" /> : null}
        {open ? (
          ready ? (
            <GuestPopoverSheet height={state.height} label={state.label} ownerFrame={ownerFrame.current} onClose={() => {
              setOpen(false);
              setHostDialog(false);
            }}>
              <div className="text-[16px] leading-[24px]">{state.content}</div>
              {state.hostAction ? (
                <button
                  type="button"
                  data-testid="guest-popover-sheet-host-action"
                  className={actionClass}
                  onClick={() => setHostDialog(true)}
                >
                  Open host dialog
                </button>
              ) : null}
              {state.hostAction ? (
                <button type="button" data-testid="guest-popover-sheet-guest-action" className={actionClass}>
                  Keep preview open
                </button>
              ) : null}
            </GuestPopoverSheet>
          ) : null
        ) : (
          <button type="button" data-testid="guest-popover-sheet-open" className={actionClass} onClick={() => {
            setBlocked(false);
            setOpen(true);
          }}>
            Open preview
          </button>
        )}
        <Tagger apply={(root) => {
          const overlay = root.querySelector('#mobile-overlay-root > [role="dialog"]');
          const sheet = overlay?.firstElementChild;
          const header = sheet?.firstElementChild;
          const content = header?.nextElementSibling;
          overlay?.setAttribute("data-testid", "panel-overlay");
          sheet?.setAttribute("data-testid", "panel-sheet");
          header?.setAttribute("data-testid", "panel-header");
          header?.querySelector("h2")?.setAttribute("data-testid", "panel-title");
          header?.querySelector("button")?.setAttribute("data-testid", "panel-close");
          content?.setAttribute("data-testid", "panel-content");
          content?.querySelector("[data-guest-popover-overlay]")?.setAttribute("data-testid", state.id);
        }} />
      </div>
    </I18nProvider>
  );
}
