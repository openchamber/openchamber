import { useLayoutEffect, useRef } from "react";

import { DesktopAutoUpdateRow } from "@/components/sections/openchamber/DesktopAutoUpdateRow";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";

import {
  desktopAutoUpdateRowErrorID,
  desktopAutoUpdateRowLocale,
  desktopAutoUpdateRowStates,
} from "../../../src/ui/desktop-auto-update-row.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of desktopAutoUpdateRowStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const control = frame?.querySelector('[role="switch"]');
    control?.setAttribute("data-testid", id);
    control?.firstElementChild?.setAttribute("data-testid", `${id}-thumb`);
    frame?.querySelector(".typography-settings-field-label")?.setAttribute("data-testid", `${id}-label`);
    frame?.querySelector("p")?.setAttribute("data-testid", `${id}-description`);
  }
  const error = root.querySelector('[data-sonner-toast][data-type="error"]');
  error?.setAttribute("data-testid", desktopAutoUpdateRowErrorID);
  error?.querySelector("[data-title]")?.setAttribute("data-testid", `${desktopAutoUpdateRowErrorID}-title`);
  error?.querySelector("[data-icon]")?.setAttribute("data-testid", `${desktopAutoUpdateRowErrorID}-icon`);
  error?.querySelector("[data-button]")?.setAttribute("data-testid", `${desktopAutoUpdateRowErrorID}-action`);
  error?.querySelector("[data-close-button]")?.setAttribute("data-testid", `${desktopAutoUpdateRowErrorID}-close`);
}

export function DesktopAutoUpdateRowFixture() {
  const saveFails = useRef(false);
  useLayoutEffect(() => {
    const previousBridge = Object.getOwnPropertyDescriptor(window, "__OPENCHAMBER_DESKTOP__");
    const previousLocale = useI18nStore.getState();
    const reads = desktopAutoUpdateRowStates.filter(({ props }) => props.enabled);
    let readIndex = 0;
    Object.defineProperty(window, "__OPENCHAMBER_DESKTOP__", {
      configurable: true,
      value: {
        async invoke(command: string, args: { enabled?: boolean }) {
          if (command === "desktop_get_auto_update") {
            const state = reads[readIndex++];
            if (state?.pendingRead) return new Promise<never>(() => undefined);
            const enabled = state?.props.autoUpdate;
            return { enabled: enabled === true, supported: enabled != null };
          }
          if (command === "desktop_set_auto_update") {
            return { enabled: args.enabled === true, supported: !saveFails.current };
          }
          return null;
        },
      },
    });
    useI18nStore.setState({ locale: desktopAutoUpdateRowLocale, dictionary: french, loadingLocale: null });
    return () => {
      if (previousBridge) Object.defineProperty(window, "__OPENCHAMBER_DESKTOP__", previousBridge);
      else Reflect.deleteProperty(window, "__OPENCHAMBER_DESKTOP__");
      useI18nStore.setState(previousLocale);
    };
  }, []);

  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {desktopAutoUpdateRowStates.map(({ id, width, direction, props, saveFails: rejectSave }) => (
          <div
            key={id}
            dir={direction}
            className="@container"
            data-testid={`${id}-frame`}
            style={{ width }}
            onClickCapture={() => { saveFails.current = rejectSave === true; }}
          >
            <DesktopAutoUpdateRow enabled={props.enabled} onEnabled={() => undefined} />
          </div>
        ))}
      </div>
      <Toaster />
    </I18nProvider>
  );
}
