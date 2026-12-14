import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { toast as sonnerToast } from "sonner";

import { MobileToaster } from "@/apps/MobileToaster";
import { toast } from "@/components/ui/toast";
import { formatMessage, I18nProvider, useI18nStore } from "@/lib/i18n";
import type { I18nKey, I18nParams } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";

import {
  MOBILE_TOASTER_DURATION_MS,
  MOBILE_TOASTER_SETTINGS_FILE,
  MOBILE_TOASTER_UPDATE_VERSION,
  mobileToasterState,
  mobileToasterStates,
} from "../../../src/ui/mobile-toaster.states";
import { Tagger } from "./tag";

const toastParts = {
  title: "[data-title]",
  description: "[data-description]",
  icon: "[data-icon]",
  action: "[data-action]",
  cancel: "[data-cancel]",
  close: "[data-close-button]",
};

function MobileToasterFrame() {
  const params = new URLSearchParams(location.search);
  const state = mobileToasterState(params.get("state") ?? (location.hash.slice(1) || params.get("unit")));
  const [dismissed, setDismissed] = useState(false);
  const seen = useRef(false);
  const frameStyle: CSSProperties & { "--oc-safe-area-top": string } = {
    width: "100vw",
    height: "100vh",
    "--oc-safe-area-top": `${state.safeAreaTop ?? 0}px`,
  };

  useLayoutEffect(() => {
    const previous = useI18nStore.getState();
    if (state.locale === "ar") useI18nStore.setState({ locale: "ar", dictionary: arabic });
    const viewportDescriptor = Object.getOwnPropertyDescriptor(window, "visualViewport");
    if (state.noVisualViewport) Object.defineProperty(window, "visualViewport", { configurable: true, value: null });
    const viewport = window.visualViewport;
    const previousOffset = viewport ? Object.getOwnPropertyDescriptor(viewport, "offsetTop") : undefined;
    if (viewport && state.visualViewportOffsetTop !== undefined) {
      Object.defineProperty(viewport, "offsetTop", { configurable: true, value: state.visualViewportOffsetTop });
    }
    const changePan = (event: KeyboardEvent) => {
      if (event.key !== "F9" || !viewport) return;
      Object.defineProperty(viewport, "offsetTop", { configurable: true, value: viewport.offsetTop > 0 ? 0 : 312.4 });
      viewport.dispatchEvent(new Event("scroll"));
    };
    window.addEventListener("keydown", changePan);
    return () => {
      window.removeEventListener("keydown", changePan);
      if (state.locale) useI18nStore.setState({ locale: previous.locale, dictionary: previous.dictionary });
      if (viewport && previousOffset) Object.defineProperty(viewport, "offsetTop", previousOffset);
      else if (viewport) Reflect.deleteProperty(viewport, "offsetTop");
      if (state.noVisualViewport && viewportDescriptor) Object.defineProperty(window, "visualViewport", viewportDescriptor);
      else if (state.noVisualViewport) Reflect.deleteProperty(window, "visualViewport");
    };
  }, [state]);

  useEffect(() => {
    if (!state.kind) return;
    const { dictionary } = useI18nStore.getState();
    const t = (key: I18nKey, args?: I18nParams) => formatMessage(dictionary, key, args);
    const title = state.details === "settings"
      ? t("settings.files.reset.title")
      : t("mobileUpdate.toast.available.title");
    const description = state.details === "settings"
      ? t("settings.files.reset.description", { files: MOBILE_TOASTER_SETTINGS_FILE })
      : state.details === "update"
        ? t("mobileUpdate.toast.available.description", { version: MOBILE_TOASTER_UPDATE_VERSION })
        : undefined;
    const action = state.actions
      ? { label: t("mobileUpdate.toast.actions.download"), onClick: () => {} }
      : state.kind === "error" || state.kind === "warning"
        ? { label: t("mobile.connectionDebug.copy"), onClick: () => {} }
        : undefined;
    const publish = state.kind === "default" ? sonnerToast : toast[state.kind];
    publish(title, {
      id: state.id,
      testId: state.id,
      duration: MOBILE_TOASTER_DURATION_MS,
      description,
      action,
      cancel: state.actions ? { label: t("dialog.common.actions.cancel"), onClick: () => {} } : undefined,
    });
    return () => { sonnerToast.dismiss(state.id); };
  }, [state]);

  return (
    <div data-testid={`${state.id}-frame`} style={frameStyle}>
      <MobileToaster />
      <Tagger apply={(root) => {
        const toast = root.querySelector("[data-sonner-toast]");
        if (toast) {
          seen.current = true;
          for (const [part, selector] of Object.entries(toastParts)) {
            toast.querySelector(selector)?.setAttribute("data-testid", `${state.id}-${part}`);
          }
        } else if (seen.current) {
          setDismissed(true);
        }
      }} />
      {dismissed ? <div data-testid={`${state.id}-dismissed`} style={{ position: "absolute", bottom: 0, insetInlineStart: 0, width: 1, height: 1 }} /> : null}
    </div>
  );
}

function MobileToasterFixture() {
  return <I18nProvider><MobileToasterFrame /></I18nProvider>;
}

export const mobileToasterFixtures = ["mobile-toaster", ...mobileToasterStates.map(({ id }) => id)]
  .map((id) => [id, MobileToasterFixture] as const);
