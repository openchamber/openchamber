import { useEffect, useLayoutEffect, useState } from "react";
import { serviceProvides } from "@openchamber/sdk";

import { GuestApprovalDialog } from "@/components/sections/extensions/GuestApprovalDialog";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import { guestApprovalDialogState, guestApprovalDialogStates } from "../../../src/ui/guest-approval-dialog.states";
import type { GuestApprovalDialogState } from "../../../src/ui/guest-approval-dialog.states";
import { Tagger } from "./tag";

function serviceParagraphs(guest: GuestApprovalDialogState["guest"]) {
  const { service } = guest;
  return [
    ...(service?.permissions?.exec?.length ? ["runs"] : []),
    ...(service?.permissions?.sockets?.length ? ["sockets"] : []),
    ...(serviceProvides(service, "browser") ? ["browser"] : []),
    ...(serviceProvides(service, "source-control") ? ["source-control"] : []),
    ...(serviceProvides(service, "notifications") ? ["notifications"] : []),
    ...(serviceProvides(service, "tracker") ? ["tracker", "tracker-tokens"] : []),
    ...(serviceProvides(service, "quota") ? (guest.quota?.providers.length ? ["quota", "quota-credentials"] : ["quota"]) : []),
    ...(service?.keepRunning ? ["keep-running"] : []),
    ...(service?.schedule ? ["schedule"] : []),
    ...(guest.mentions ? ["mentions"] : []),
    ...(guest.sessionEvents?.events.length ? ["events"] : []),
  ];
}

function tagDialog(root: HTMLElement, state: GuestApprovalDialogState) {
  const { guest, id } = state;
  const frame = root.querySelector(`[data-testid="${id}-frame"]`);
  const popup = frame?.querySelector('[data-slot="dialog-content"]');
  if (!popup) return;
  popup.setAttribute("data-testid", id);
  const tag = (element: Element | null | undefined, part: string) => element?.setAttribute("data-testid", `${id}-${part}`);
  tag(frame?.querySelector('[data-slot="dialog-overlay"]'), "backdrop");
  for (const part of ["header", "title", "description", "footer", "close"]) {
    tag(popup.querySelector(`[data-slot="dialog-${part}"]`), part);
  }
  const buttons = popup.querySelectorAll('[data-slot="dialog-footer"] > button');
  tag(buttons[0], "decline");
  if (state.later) tag(buttons[1], "later");
  tag(buttons[buttons.length - 1], "approve");
  const rows = popup.querySelectorAll(":scope > ul > li");
  guest.capabilities.requested.forEach((capability, index) => {
    const row = rows[index];
    const part = `capability-${capability}`;
    tag(row, part);
    tag(row?.firstElementChild, `${part}-icon-bg`);
    const body = row?.children[1];
    tag(body?.firstElementChild, `${part}-title`);
    const paragraphs = body?.querySelectorAll("p");
    tag(paragraphs?.[0], `${part}-detail`);
    const paragraphParts = capability === "service" ? serviceParagraphs(guest) : [capability];
    paragraphParts.forEach((name, paragraphIndex) => tag(paragraphs?.[paragraphIndex + 1], `${part}-${name}`));
    const lists = row?.querySelectorAll("ul");
    const details = capability === "service"
      ? [
        ...(guest.service?.provides?.includes("tracker") ? ["tracker"] : []),
        ...(guest.service?.provides?.includes("quota") && guest.quota?.providers.length ? ["quota"] : []),
        ...(guest.service?.schedule ? ["schedule"] : []),
        ...(guest.sessionEvents?.events.length ? ["events"] : []),
      ]
      : [capability === "links" ? "links" : capability === "wake" ? "waits" : "listed"];
    lists?.forEach((list, listIndex) => {
      Array.from(list.children).forEach((entry, entryIndex) => {
        tag(entry, `${part}-${details[listIndex]}-item-${entryIndex + 1}`);
      });
    });
  });
}

function ApprovalFrame({ state }: { state: GuestApprovalDialogState }) {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [guest, setGuest] = useState(state.closed ? null : state.guest);
  const [surfaceReady, setSurfaceReady] = useState(false);
  const { t, locale } = useI18n();
  const close = () => setGuest(null);

  useLayoutEffect(() => {
    const previous = window.__OPENCHAMBER_SURFACE__;
    window.__OPENCHAMBER_SURFACE__ = state.phone ? "mobile" : "desktop";
    setSurfaceReady(true);
    return () => { window.__OPENCHAMBER_SURFACE__ = previous; };
  }, [state.phone]);

  useEffect(() => {
    if (locale !== state.locale) void useI18nStore.getState().setLocale(state.locale);
  }, [locale, state.locale]);

  return (
    <div ref={setFrame} dir={state.direction} data-testid={`${state.id}-frame`}
      className="relative overflow-hidden bg-background p-4 text-foreground"
      style={{ width: state.width, height: state.height, transform: "translateZ(0)" }}
    >
      {surfaceReady && locale === state.locale && frame ? (
        <>
          {guest === null ? (
            <Button data-testid={`${state.id}-trigger`} size="sm" variant="outline" onClick={() => setGuest(state.guest)}>
              {t("settings.extensions.review")}
            </Button>
          ) : null}
          <OverlayContainerContext.Provider value={frame}>
            <GuestApprovalDialog guest={guest} busy={state.busy ?? false} onApprove={close} onDecline={close}
              onLater={state.later ? close : undefined} onDismiss={close} />
          </OverlayContainerContext.Provider>
          <Tagger apply={(root) => tagDialog(root, state)} />
        </>
      ) : null}
    </div>
  );
}

export function GuestApprovalDialogFixture() {
  const params = new URLSearchParams(location.search);
  const state = guestApprovalDialogState(params.get("state") ?? (location.hash.slice(1) || params.get("unit") || undefined));
  return <I18nProvider><ApprovalFrame key={state.id} state={state} /></I18nProvider>;
}

export const guestApprovalDialogFixtures = guestApprovalDialogStates.map(({ id }) => [id, GuestApprovalDialogFixture] as const);
