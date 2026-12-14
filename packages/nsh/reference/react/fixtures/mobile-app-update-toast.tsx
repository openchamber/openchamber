import * as React from "react";

import { MobileAppUpdateToast } from "@/components/update/MobileAppUpdateToast";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "@/components/ui/toast";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { useUpdateStore } from "@/stores/useUpdateStore";
import { getDeferredSafeStorage } from "@/stores/utils/safeStorage";

import {
  mobileAppUpdateToastStates,
  mobileUpdateDismissedKey,
  mobileUpdateDownloadUrl,
  mobileUpdateFixture,
  mobileUpdateID,
  mobileUpdateOffset,
  mobileUpdateState,
  mobileUpdateToastID,
} from "../../../src/ui/mobile-app-update-toast.states";
import { Tagger } from "./tag";

function Fixture() {
  const [state, setState] = React.useState(() => mobileUpdateState(new URLSearchParams(location.search).get("state")));
  const [ready, setReady] = React.useState(false);
  const [empty, setEmpty] = React.useState(true);
  const platform = React.useRef(state.props.clientPlatform);

  React.useLayoutEffect(() => {
    const capacitor = Object.getOwnPropertyDescriptor(window, "Capacitor");
    const initialUpdate = useUpdateStore.getState();
    const storage = getDeferredSafeStorage();
    const previousDismissal = storage.getItem(mobileUpdateDismissedKey);
    const open = window.open;
    Object.defineProperty(window, "Capacitor", {
      configurable: true,
      value: { getPlatform: () => platform.current },
    });
    window.open = (...args) => String(args[0]) === mobileUpdateDownloadUrl ? null : open.apply(window, args);
    storage.removeItem(mobileUpdateDismissedKey);
    return () => {
      toast.dismiss(mobileUpdateToastID);
      useUpdateStore.setState(initialUpdate);
      if (capacitor) Object.defineProperty(window, "Capacitor", capacitor);
      else Reflect.deleteProperty(window, "Capacitor");
      window.open = open;
      if (previousDismissal === null) storage.removeItem(mobileUpdateDismissedKey);
      else storage.setItem(mobileUpdateDismissedKey, previousDismissal);
    };
  }, []);

  React.useLayoutEffect(() => {
    const { available, runtimeType, clientPlatform, version, downloadUrl } = state.props;
    platform.current = clientPlatform;
    if (state.previouslyDismissed && version) getDeferredSafeStorage().setItem(mobileUpdateDismissedKey, version);
    useUpdateStore.setState({
      available: available ?? false,
      runtimeType: runtimeType ?? null,
      info: { available: available ?? false, currentVersion: "2.8.0", version, downloadUrl },
    });
    if (useI18nStore.getState().locale === state.locale) setReady(true);
    else void useI18nStore.getState().setLocale(state.locale).then((loaded) => setReady(loaded));
  }, [state]);

  const id = mobileUpdateID(state.id);
  const style: React.CSSProperties & { "--width": string } = { "--width": `${state.width}px` };
  const tag = React.useCallback((root: HTMLElement) => {
    const item = root.querySelector("[data-sonner-toast]");
    setEmpty(!item);
    if (!item || !state.shown) return;
    item.setAttribute("data-testid", id);
    item.querySelector("[data-icon]")?.setAttribute("data-testid", `${id}-icon`);
    item.querySelector("[data-title]")?.setAttribute("data-testid", `${id}-title`);
    item.querySelector("[data-description]")?.setAttribute("data-testid", `${id}-description`);
    item.querySelector("[data-action]")?.setAttribute("data-testid", `${id}-action`);
    item.querySelector("[data-close-button]")?.setAttribute("data-testid", `${id}-close`);
  }, [id, state.shown]);

  return (
    <div style={{ ...mobileUpdateFixture, position: "relative" }}>
      <Toaster
        position="top-center"
        layout="banner"
        offset={mobileUpdateOffset(state.width)}
        style={style}
      />
      {ready ? <MobileAppUpdateToast /> : null}
      <Tagger apply={tag} />
      <div style={{ position: "absolute", bottom: 16, insetInlineStart: 16, display: "flex", gap: 8 }} dir="ltr">
        {mobileAppUpdateToastStates.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-label={option.id}
            data-testid={mobileUpdateID(`select-${option.id}`)}
            onClick={async () => {
              if (useI18nStore.getState().locale !== option.locale) {
                if (!(await useI18nStore.getState().setLocale(option.locale))) return;
              }
              setState(option);
            }}
            style={{ width: 32, height: 32 }}
          />
        ))}
      </div>
      {ready ? <div data-testid={mobileUpdateID(`state-${state.id}`)} style={{ position: "absolute", bottom: 0, width: 1, height: 1 }} /> : null}
      {ready && empty ? <div data-testid={mobileUpdateID("empty")} style={{ position: "absolute", bottom: 0, width: 1, height: 1 }} /> : null}
    </div>
  );
}

export function MobileAppUpdateToastFixture() {
  return (
    <I18nProvider>
      <Fixture />
    </I18nProvider>
  );
}
