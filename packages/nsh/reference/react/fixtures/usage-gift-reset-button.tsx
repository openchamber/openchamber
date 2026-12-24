import { useEffect, useLayoutEffect, useState } from "react";
import { z } from "zod";

import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { UsageGiftResetButton } from "@/components/usage/UsageGiftResetButton";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { useQuotaStore } from "@/stores/useQuotaStore";
import { useUIStore } from "@/stores/useUIStore";

import {
  GIFT_RESET_FIXTURE_ERROR, GIFT_RESET_FIXTURE_FRAME, GIFT_RESET_FIXTURE_LOCALE, usageGiftResetButtonStates,
} from "../../../src/ui/usage-gift-reset-button.states";
import type { UsageGiftResetButtonState } from "../../../src/ui/usage-gift-reset-button.states";

const casesByRecord = new Map(usageGiftResetButtonStates.map((state) => [state.props.window.giftReset?.recordId, state]));
const activationBody = z.object({ recordId: z.number() });

function tagFixture() {
  const openTriggers: { id: string; box: DOMRect }[] = [];
  for (const { id } of usageGiftResetButtonStates) {
    const frame = document.querySelector(`[data-testid="${id}-frame"]`);
    const trigger = frame?.querySelector('[data-slot="tooltip-trigger"]');
    const button = trigger?.querySelector("button");
    const icon = button?.querySelector("svg");
    if (!trigger || !button || !icon) continue;
    trigger.setAttribute("data-testid", `${id}-trigger`);
    button.setAttribute("data-testid", id);
    icon.setAttribute("data-testid", `${id}-${icon.querySelector('use[href="#oc-loader-4"]') ? "spinner" : "gift"}`);
    if (trigger.hasAttribute("data-popup-open")) openTriggers.push({ id, box: trigger.getBoundingClientRect() });
  }
  for (const popup of document.querySelectorAll('[data-slot="tooltip-content"][data-open]')) {
    const box = (popup.parentElement ?? popup).getBoundingClientRect();
    const distance = (anchor: DOMRect) => (
      Math.min(Math.abs(box.bottom - anchor.top), Math.abs(box.top - anchor.bottom))
      + Math.abs(box.left + box.width / 2 - anchor.left - anchor.width / 2)
    );
    const [owner] = [...openTriggers].sort((a, b) => distance(a.box) - distance(b.box));
    if (!owner || distance(owner.box) > 2) continue;
    popup.setAttribute("data-testid", `${owner.id}-tooltip`);
    const portal = popup.closest("[data-base-ui-portal]");
    if (portal?.parentElement === document.body) document.getElementById("fixture")?.append(portal);
  }
  for (const toast of document.querySelectorAll("[data-sonner-toast][data-type]")) {
    const id = `usage-gift-reset-button-toast-${toast.getAttribute("data-type")}`;
    toast.setAttribute("data-testid", id);
  }
}

function StateFrame({ state }: { state: UsageGiftResetButtonState }) {
  useEffect(() => {
    queueMicrotask(() => {
      if (state.pending) document.querySelector<HTMLButtonElement>(`[data-testid="${state.id}-frame"] button`)?.click();
      if (state.tooltipOpen) {
        document.querySelector(`[data-testid="${state.id}-trigger"]`)
          ?.dispatchEvent(new MouseEvent("mouseenter"));
      }
    });
  }, [state]);
  return (
    <div
      data-testid={`${state.id}-frame`}
      dir={state.direction}
      style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", width: state.width }}
    >
      <UsageGiftResetButton {...state.props} />
    </div>
  );
}

function States() {
  useLayoutEffect(() => {
    const observer = new MutationObserver(tagFixture);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-open", "data-popup-open", "href", "style"],
    });
    tagFixture();
    return () => observer.disconnect();
  }, []);
  return (
    <TooltipProvider>
      <div dir="ltr" style={{
        display: "flex", flexDirection: "column", alignItems: "flex-start", ...GIFT_RESET_FIXTURE_FRAME,
      }}>
        {usageGiftResetButtonStates.map((state) => <StateFrame key={state.id} state={state} />)}
      </div>
      <Toaster />
    </TooltipProvider>
  );
}

export function UsageGiftResetButtonFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const originalFetch = window.fetch;
    const originalRefresh = useQuotaStore.getState().fetchProviderQuota;
    const originalTimeFormat = useUIStore.getState().timeFormatPreference;
    const fixture = document.getElementById("fixture");
    fixture?.style.setProperty("float", "left");
    useQuotaStore.setState({ fetchProviderQuota: async () => true });
    useUIStore.setState({ timeFormatPreference: "auto" });
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      if (!url.pathname.endsWith("/gift-reset/use")) return originalFetch(input, init);
      const body = activationBody.parse(JSON.parse(String(init?.body)));
      const outcome = casesByRecord.get(body.recordId)?.outcome;
      if (outcome === "hold") return new Promise<Response>(() => {});
      return Promise.resolve(outcome === "success"
        ? Response.json({})
        : Response.json({ error: GIFT_RESET_FIXTURE_ERROR }, { status: 409 }));
    };
    void useI18nStore.getState().applyProfileLocale(GIFT_RESET_FIXTURE_LOCALE).then(setReady);
    return () => {
      window.fetch = originalFetch;
      useQuotaStore.setState({ fetchProviderQuota: originalRefresh });
      useUIStore.setState({ timeFormatPreference: originalTimeFormat });
      fixture?.style.removeProperty("float");
    };
  }, []);
  return <I18nProvider>{ready ? <States /> : null}</I18nProvider>;
}
