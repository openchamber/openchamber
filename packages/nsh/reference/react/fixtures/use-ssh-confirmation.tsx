import { useEffect, useState } from "react";

import { useSshConfirmation } from "@/components/sections/remote-instances/useSshConfirmation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import { sshConfirmationStates } from "../../../src/ui/use-ssh-confirmation.states";
import type { SshConfirmationState } from "../../../src/ui/use-ssh-confirmation.states";
import { Tagger } from "./tag";

function ConfirmationForm({ state }: { state: SshConfirmationState }) {
  const { t } = useI18n();
  const { confirm, dialog } = useSshConfirmation(state.instanceId);
  const [answered, setAnswered] = useState(false);
  const ask = () => {
    setAnswered(false);
    void confirm(state.messageKey, state.actionKey).then(() => setAnswered(true));
  };

  useEffect(() => {
    if (state.initiallyOpen) void confirm(state.messageKey, state.actionKey).then(() => setAnswered(true));
  }, [confirm, state]);

  const form = (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8 }}>
      {state.nested ? <Input aria-label={t("settings.remoteInstances.page.field.sshPasswordOptional")} /> : null}
      <Button data-testid={`${state.id}-trigger`} variant="outline" disabled={!state.instanceId} onClick={ask}>
        {t(state.actionKey ?? "settings.common.actions.saveChanges")}
      </Button>
      {answered ? <div data-testid={`${state.id}-settled`} style={{ width: 1, height: 1 }} /> : null}
    </div>
  );
  return (
    <>
      {state.nested ? (
        <Dialog open>
          <DialogContent showCloseButton={false} aria-describedby={undefined}>
            <DialogTitle>{t("settings.remoteInstances.page.title")}</DialogTitle>
            {form}
            {dialog}
          </DialogContent>
        </Dialog>
      ) : <>{form}{dialog}</>}
      <Tagger apply={(root) => {
        const popups = root.querySelectorAll('[data-slot="dialog-content"]');
        const popup = popups[state.nested ? 1 : 0];
        if (!popup) return;
        const tag = (element: Element | null | undefined, part: string) => element?.setAttribute("data-testid", `${state.id}-${part}`);
        tag(popup, "popup");
        tag(popup.parentElement?.previousElementSibling, "backdrop");
        tag(popup.querySelector('[data-slot="dialog-header"]'), "header");
        tag(popup.querySelector('[data-slot="dialog-title"]'), "title");
        tag(popup.querySelector('[data-slot="dialog-description"]'), "message");
        const footer = popup.querySelector('[data-slot="dialog-footer"]');
        tag(footer, "footer");
        const buttons = footer?.querySelectorAll("button");
        tag(buttons?.[0], "cancel");
        tag(buttons?.[1], "action");
        const close = popup.querySelector('[data-slot="dialog-close"]');
        const closeLabel = close?.querySelector<HTMLElement>(".sr-only");
        if (close && closeLabel?.textContent) {
          close.setAttribute("aria-label", closeLabel.textContent);
          closeLabel.hidden = true;
        }
      }} />
    </>
  );
}

function fixture(state: SshConfirmationState) {
  return function SshConfirmationFixture() {
    const [frame, setFrame] = useState<HTMLDivElement | null>(null);
    const locale = useI18nStore((current) => current.locale);
    if (state.sheet) window.__OPENCHAMBER_SURFACE__ = "mobile";
    useEffect(() => {
      if (state.locale !== locale) void useI18nStore.getState().applyProfileLocale(state.locale);
    }, [locale]);
    return (
      <div ref={setFrame} dir={state.direction} style={{
        position: "relative", transform: "translateZ(0)", overflow: "hidden",
        width: state.width, height: state.height, padding: 16,
      }}>
        {frame && locale === state.locale ? (
          <I18nProvider>
            <OverlayContainerContext.Provider value={frame}>
              <ConfirmationForm state={state} />
            </OverlayContainerContext.Provider>
          </I18nProvider>
        ) : null}
      </div>
    );
  };
}

export const sshConfirmationFixtures = sshConfirmationStates.map((state) => [state.id, fixture(state)] as const);
