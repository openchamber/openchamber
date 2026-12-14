import * as React from "react";

import { GuestModelPicker } from "@/components/layout/GuestModelPicker";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useGuestModelPickStore } from "@/lib/guests/model-pick";
import { I18nProvider } from "@/lib/i18n";
import { useConfigStore } from "@/stores/useConfigStore";

import {
  GUEST_MODEL_PICKER_CURRENT,
  GUEST_MODEL_PICKER_FRAME,
  GUEST_MODEL_PICKER_GUEST,
  guestModelPickerProviders,
  guestModelPickerStateOf,
} from "../../../src/ui/guest-model-picker.states";
import { PortalsInFixture } from "./portals";

const state = guestModelPickerStateOf(new URLSearchParams(window.location.search).get("state"));

const originalFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input, init) => {
  const target = String(input instanceof Request ? input.url : input);
  if (target.includes("/api/")) return new Promise<Response>(() => undefined);
  return originalFetch(input, init);
};

function tag() {
  const dialog = document.querySelector('[role="dialog"]');
  if (!dialog) return;
  dialog.setAttribute("data-testid", state.id);
  dialog.querySelector('[data-slot="dialog-title"]')?.setAttribute("data-testid", `${state.id}-title`);
  dialog.querySelector('[data-slot="dialog-description"]')?.setAttribute("data-testid", `${state.id}-guest`);
  dialog.querySelector("[data-guest-model-picker-state]")?.setAttribute("data-testid", `${state.id}-state`);
}

export function GuestModelPickerFixture() {
  React.useState(() => {
    useConfigStore.setState({ providers: guestModelPickerProviders });
    useGuestModelPickStore.setState({
      request: { guestId: GUEST_MODEL_PICKER_GUEST, directory: state.directory, current: GUEST_MODEL_PICKER_CURRENT, settle: () => undefined },
      loadFailed: state.loadFailed,
    });
    return null;
  });
  React.useLayoutEffect(() => {
    document.documentElement.dir = state.direction;
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true });
    tag();
    return () => observer.disconnect();
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider>
        <PortalsInFixture />
        <div style={GUEST_MODEL_PICKER_FRAME}>
          <GuestModelPicker />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
