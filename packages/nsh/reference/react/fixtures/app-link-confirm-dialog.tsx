import { useLayoutEffect, useState, useSyncExternalStore } from "react";

import { AppLinkConfirmDialog } from "@/components/chat/AppLinkConfirmDialog";
import {
  getAppLinkConfirmationSnapshot,
  openAppLinkWithConfirmation,
  settleAppLinkConfirmation,
  subscribeAppLinkConfirmation,
} from "@/components/chat/appLinkConfirmation";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useAppLinkTrustStore } from "@/stores/appLinkTrustStore";

import { appLinkConfirmDialogStates, appLinkConfirmFixtureRequest } from "../../../src/ui/app-link-confirm-dialog.states";
import type { AppLinkConfirmDialogState } from "../../../src/ui/app-link-confirm-dialog.states";
import { Tagger } from "./tag";

function ask(url: string) {
  const { scheme } = appLinkConfirmFixtureRequest;
  const trustStore = useAppLinkTrustStore.getState();
  trustStore.removeTrustedScheme(scheme);
  void openAppLinkWithConfirmation(url).finally(() => trustStore.removeTrustedScheme(scheme));
}

function tagDialog(root: HTMLElement, id: string) {
  const tag = (selector: string, part: string) => {
    root.querySelector(selector)?.setAttribute("data-testid", part ? `${id}-${part}` : id);
  };
  tag('[data-slot="dialog-content"]', "");
  tag('[data-slot="dialog-overlay"]', "backdrop");
  tag('[data-slot="dialog-header"]', "header");
  tag('[data-slot="dialog-title"]', "title");
  tag('[data-slot="dialog-description"]', "description");
  tag('[data-slot="dialog-header"] + div', "url");
  tag('[data-slot="dialog-footer"]', "footer");
  for (const [index, part] of ["cancel", "trust", "open"].entries()) {
    tag(`[data-slot="dialog-footer"] > button:nth-child(${index + 1})`, part);
  }
  tag('[data-slot="dialog-close"]', "close");
  const close = root.querySelector('[data-slot="dialog-close"]');
  const closeLabel = close?.querySelector<HTMLElement>(".sr-only");
  if (close && closeLabel) {
    close.setAttribute("aria-label", closeLabel.textContent ?? "");
    closeLabel.hidden = true;
  }
}

function Fixture({ state }: { state: AppLinkConfirmDialogState }) {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const { locale, setLocale, t } = useI18n();
  const request = useSyncExternalStore(subscribeAppLinkConfirmation, getAppLinkConfirmationSnapshot);

  useLayoutEffect(() => {
    if (state.locale !== locale) void setLocale(state.locale);
  }, [state.locale, locale, setLocale]);

  useLayoutEffect(() => {
    if (state.request) ask(state.request.url);
    return () => {
      if (getAppLinkConfirmationSnapshot()) settleAppLinkConfirmation("cancel");
    };
  }, [state.request]);

  return (
    <div ref={setFrame} dir={state.direction} className="relative h-dvh w-dvw overflow-hidden">
      {frame && locale === state.locale ? (
        <OverlayContainerContext.Provider value={frame}>
          <Tagger apply={(root) => tagDialog(root, state.id)} />
          <div className="p-4">
            <Button
              data-testid={request ? `${state.id}-pending-trigger` : `${state.id}-trigger`}
              variant="outline"
              onClick={() => ask((state.request ?? appLinkConfirmFixtureRequest.request).url)}
            >
              {t("chat.appLink.confirm.title")}
            </Button>
          </div>
          <AppLinkConfirmDialog />
        </OverlayContainerContext.Provider>
      ) : null}
    </div>
  );
}

function renderFixture(state: AppLinkConfirmDialogState) {
  return <I18nProvider><Fixture state={state} /></I18nProvider>;
}

export function AppLinkConfirmDialogFixture() {
  return renderFixture(appLinkConfirmDialogStates.open);
}

export function AppLinkConfirmDialogClosedFixture() {
  return renderFixture(appLinkConfirmDialogStates.closed);
}

export function AppLinkConfirmDialogNarrowFixture() {
  return renderFixture(appLinkConfirmDialogStates.narrow);
}

export function AppLinkConfirmDialogRtlFixture() {
  return renderFixture(appLinkConfirmDialogStates.rtl);
}
