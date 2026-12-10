import * as React from "react";

import { Toaster } from "@/components/ui/sonner";
import { toast } from "@/components/ui/toast";
import { I18nProvider } from "@/lib/i18n";
import { toast as sonnerToast } from "sonner";

import { TOAST_DURATION_MS, TOAST_FIXTURE, toastStates } from "../../../src/ui/sonner.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const tag = (root: HTMLElement) => {
  for (const state of toastStates) {
    const item = root.querySelector(`[data-sonner-toaster][data-toaster-id="${state.position}"] [data-sonner-toast]`)
      ?? [...root.querySelectorAll<HTMLElement>("[data-sonner-toaster]")]
        .find((toaster) => toaster.dataset.yPosition === state.position.split("-")[0] && toaster.dataset.xPosition === (state.position.split("-")[1] === "center" ? "center" : state.position.split("-")[1]))
        ?.querySelector("[data-sonner-toast]");
    if (!item) continue;
    const set = (el: Element | null | undefined, name: string) => {
      if (el && el.getAttribute("data-testid") !== name) el.setAttribute("data-testid", name);
    };
    set(item, state.id);
    set(item.querySelector("[data-icon]"), `${state.id}-icon`);
    set(item.querySelector("[data-title]"), `${state.id}-title`);
    set(item.querySelector("[data-description]"), `${state.id}-description`);
    set(item.querySelector("[data-button]:not([data-cancel])"), `${state.id}-action`);
    set(item.querySelector("[data-cancel]"), `${state.id}-cancel`);
    set(item.querySelector("[data-close-button]"), `${state.id}-close`);
  }
};

function Show() {
  React.useEffect(() => {
    for (const state of toastStates) {
      const data = {
        id: state.id,
        toasterId: state.position,
        description: state.description,
        duration: TOAST_DURATION_MS,
        action: state.action ? { label: state.action, onClick: () => {} } : undefined,
        cancel: state.cancel ? { label: state.cancel, onClick: () => {} } : undefined,
      };
      if (state.kind === "loading") sonnerToast.loading(state.title, data);
      else if (state.kind === "default") sonnerToast(state.title, data);
      else toast[state.kind](state.title, data);
    }
  }, []);
  return null;
}

export function SonnerFixture() {
  return (
    <I18nProvider>
      <PortalsInFixture />
      <Tagger apply={tag} />
      <div style={{ ...TOAST_FIXTURE }}>
        {[...new Set(toastStates.map((state) => state.position))].map((position) => (
          <Toaster key={position} id={position} position={position} />
        ))}
        <Show />
      </div>
    </I18nProvider>
  );
}
