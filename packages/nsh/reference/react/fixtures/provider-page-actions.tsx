import { useLayoutEffect, useRef } from "react";

import { ProviderPageActions } from "@/components/sections/providers/ProviderPageActions";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { providerPageActionsStates } from "../../../src/ui/provider-page-actions.states";
import type { ProviderPageActionsState } from "../../../src/ui/provider-page-actions.states";
import { Tagger } from "./tag";

const setID = (element: Element | null | undefined, id: string) => element?.setAttribute("data-testid", id);
const prefix = "provider-page-actions";

function stubProviderWrites() {
  const original = window.fetch;
  window.fetch = (request, init) => {
    const path = new URL(request instanceof Request ? request.url : request, location.href).pathname;
    if (path === "/api/plugin") return Promise.resolve(Response.json(["fixture-plugin"]));
    if (path === "/api/integration" || path === "/api/websearch/provider") return Promise.resolve(Response.json([]));
    const providerId = path.split("/").find((part) => part.startsWith(`${prefix}-`));
    if (!providerId) return original(request, init);
    const state = providerPageActionsStates.find(({ id }) => id === providerId);
    if (path.endsWith("/removal-check")) {
      return Promise.resolve(state?.result === "failure"
        ? Response.json({ removable: false }, { status: 403 })
        : Response.json({ removable: true }));
    }
    if (path.endsWith("/auth")) {
      if (state?.result === "pending") return new Promise<Response>(() => {});
      return Promise.resolve(Response.json({ removed: state?.result !== "missing" }));
    }
    if (path.startsWith("/api/config/provider-icon/") || path.endsWith("/logo") && state?.result !== "cleanup-failure") {
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    return Promise.resolve(Response.json({}, { status: 404 }));
  };
  return () => { window.fetch = original; };
}

function FixtureRows() {
  const { t, label, locale, setLocale } = useI18n();
  const active = useRef<ProviderPageActionsState | undefined>(undefined);
  useLayoutEffect(stubProviderWrites, []);

  const tag = (root: HTMLElement) => {
    for (const state of providerPageActionsStates) {
      const row = root.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
      setID(row, state.id);
      const buttons = row?.querySelectorAll(":scope > button");
      let index = 0;
      if (state.edit) setID(buttons?.[index++], `${state.id}-edit`);
      if (state.disable) setID(buttons?.[index++], `${state.id}-disable`);
      if (state.props.removableFrom) setID(buttons?.[index], `${state.id}-remove`);
    }
    const popup = root.querySelector('[data-slot="dialog-content"]');
    if (popup && active.current) {
      const id = `${active.current.id}-confirm`;
      setID(popup, `${id}-popup`);
      setID(popup.querySelector('[data-slot="dialog-header"]'), `${id}-header`);
      setID(popup.querySelector('[data-slot="dialog-title"]'), `${id}-title`);
      setID(popup.querySelector('[data-slot="dialog-description"]'), `${id}-message`);
      const footer = popup.querySelector('[data-slot="dialog-footer"]');
      setID(footer, `${id}-footer`);
      const buttons = footer?.querySelectorAll("button");
      setID(buttons?.[0], `${id}-decline`);
      setID(buttons?.[1], `${id}-action`);
    }
  };

  return (
    <OverlayContainerContext.Provider value={document.getElementById("fixture")}>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {providerPageActionsStates.map((state) => (
          <div
            key={state.id}
            dir={state.direction}
            data-testid={`${state.id}-frame`}
            style={{ width: state.width }}
            onClickCapture={(event) => {
              if (event.target instanceof Element && event.target.closest(`[data-testid="${state.id}-remove"]`)) active.current = state;
            }}
          >
            <ProviderPageActions
              {...state.props}
              toggleLockReason={state.locked ? t("settings.providers.enterpriseMode") : undefined}
              onEdit={state.edit ? () => {} : null}
              onDisable={state.disable ? () => {} : null}
              onRemoveSettled={() => {}}
            />
          </div>
        ))}
        <Button
          data-testid={`${prefix}-${locale === "ar" ? "translated" : "translate"}`}
          size="xs"
          variant="outline"
          onClick={() => setLocale("ar")}
        >
          {label("ar")}
        </Button>
      </div>
      <Toaster position="bottom-right" />
    </OverlayContainerContext.Provider>
  );
}

export function ProviderPageActionsFixture() {
  return <I18nProvider><FixtureRows /></I18nProvider>;
}
