import { useLayoutEffect, useState } from "react";

import { SharedPageCardDialog } from "@/components/chat/sharePages/received/SharedPageCardDialog";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";

import { sharedPageCardDialogReference, sharedPageCardDialogState } from "../../../src/ui/shared-page-card-dialog.states";
import { Tagger } from "./tag";

function tagDialog(frame: HTMLElement, id: string) {
  const popup = frame.querySelector('[data-slot="dialog-content"]');
  if (!popup) return;
  for (const [part, testID] of [
    ["content", id],
    ["overlay", `${id}-backdrop`],
    ["close", `${id}-close`],
  ]) {
    frame.querySelector(`[data-slot="dialog-${part}"]`)?.setAttribute("data-testid", testID);
  }
}

function Frame({ state }: { state: ReturnType<typeof sharedPageCardDialogState> }) {
  const { id, width, height, direction, props } = state;
  const { t } = useI18n();
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [reference, setReference] = useState<Parameters<typeof SharedPageCardDialog>[0]["reference"]>(props.reference);
  const [triggerFocused, setTriggerFocused] = useState(false);
  return (
    <div
      ref={setFrame}
      dir={direction}
      className="relative overflow-hidden bg-background text-foreground"
      style={{ width, height, transform: "translateZ(0)" }}
    >
      <div className="flex items-start p-4">
        <Button
          variant="ghost"
          size="sm"
          data-testid={`${id}-open`}
          onFocus={() => setTriggerFocused(true)}
          onBlur={() => setTriggerFocused(false)}
          onClick={() => setReference(props.reference ?? sharedPageCardDialogReference)}
        >
          {t("chat.sharedPage.card.open")}
        </Button>
      </div>
      {frame && (
        <OverlayContainerContext.Provider value={frame}>
          <SharedPageCardDialog reference={reference} onChange={setReference} onClose={() => setReference(null)} />
          <Tagger apply={() => tagDialog(frame, id)} />
        </OverlayContainerContext.Provider>
      )}
      {triggerFocused && reference === null ? (
        <div data-testid={`${id}-trigger-focused`} className="absolute start-0 top-0 size-px pointer-events-none" />
      ) : null}
    </div>
  );
}

export function SharedPageCardDialogFixture() {
  const params = new URLSearchParams(location.search);
  const state = sharedPageCardDialogState(params.get("state") ?? (location.hash.slice(1) || params.get("unit") || undefined));
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const original = window.fetch;
    const surface = window.__OPENCHAMBER_SURFACE__;
    if (state.props.bottomSheet) window.__OPENCHAMBER_SURFACE__ = "mobile";
    window.fetch = (input, init) => {
      const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
      if (path === "/api/openchamber/received-pages/fixture-loading" || path === "/api/openchamber/received-pages/fixture-loading/status") {
        return new Promise<Response>(() => {});
      }
      return original(input, init);
    };
    void useI18nStore.getState().setLocale(state.locale).then((loaded) => setReady(loaded));
    return () => {
      window.fetch = original;
      window.__OPENCHAMBER_SURFACE__ = surface;
    };
  }, [state.locale, state.props.bottomSheet]);

  return ready ? <I18nProvider><Frame state={state} /></I18nProvider> : null;
}
