import { useLayoutEffect, useRef } from "react";
import { RecoveryKitPanel } from "@/components/sections/account/storage/RecoveryKitPanel";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider } from "@/lib/i18n";

import { recoveryKitPanelStates } from "../../../src/ui/recovery-kit-panel.states";
import { Tagger } from "./tag";

const tagAll = (root: HTMLElement) => {
  for (const { id, props } of recoveryKitPanelStates) {
    const panel = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    if (!panel) continue;
    const set = (element: Element | null | undefined, testID: string) => element?.setAttribute("data-testid", testID);
    set(panel, id);
    const heading = panel.firstElementChild;
    set(heading?.children[0], `${id}-title`);
    set(heading?.children[1], `${id}-description`);
    if (props.kind === "new-kit") set(heading?.children[2], `${id}-new-description`);
    const code = panel.querySelector("code");
    set(code, `${id}-kit`);
    code?.querySelectorAll("span").forEach((line, index) => set(line, `${id}-kit-line-${index}`));
    const kitButtons = code?.nextElementSibling?.querySelectorAll("button");
    set(kitButtons?.[0], `${id}-copy`);
    set(kitButtons?.[1], `${id}-download`);
    const form = panel.querySelector("form");
    set(form?.querySelector("label"), `${id}-check-label`);
    set(form?.querySelector("input"), `${id}-check`);
    const formButtons = form?.querySelectorAll("button");
    set(formButtons?.[0], `${id}-confirm`);
    set(formButtons?.[1], `${id}-cancel`);
    set(panel.lastElementChild, `${id}-error`);
  }
  root.querySelector("[data-sonner-toast][data-type='success']")?.setAttribute("data-testid", "recovery-kit-panel-copied");
};

export function RecoveryKitPanelFixture() {
  const active = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    const command = Object.getOwnPropertyDescriptor(document, "execCommand");
    const click = HTMLAnchorElement.prototype.click;
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
      writeText: async (value: string) => {
        if (active.current?.dataset.copyFails === "true") throw new Error("Clipboard unavailable");
        active.current?.setAttribute("data-copied-kit", value);
      },
    } });
    Object.defineProperty(document, "execCommand", { configurable: true, value: () => false });
    HTMLAnchorElement.prototype.click = function () {
      if (this.download !== "openchamber-recovery-kit.txt") return click.call(this);
      active.current?.setAttribute("data-download-name", this.download);
      active.current?.setAttribute("data-download-text", decodeURIComponent(this.href.split(",").slice(1).join(",")));
    };
    return () => {
      if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
      else Reflect.deleteProperty(navigator, "clipboard");
      if (command) Object.defineProperty(document, "execCommand", command);
      else Reflect.deleteProperty(document, "execCommand");
      HTMLAnchorElement.prototype.click = click;
    };
  }, []);
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {recoveryKitPanelStates.map(({ id, width, direction, copyFails, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} data-copy-fails={copyFails} style={{ width }} onClickCapture={(event) => { active.current = event.currentTarget; }}>
            <RecoveryKitPanel
              {...props}
              onConfirm={(check) => document.querySelector(`[data-testid="${id}-frame"]`)?.setAttribute("data-confirmed-check", check)}
              onCancel={() => document.querySelector(`[data-testid="${id}-frame"]`)?.setAttribute("data-cancelled", "true")}
            />
          </div>
        ))}
        <Tagger apply={tagAll} />
      </div>
      <Toaster />
    </I18nProvider>
  );
}
