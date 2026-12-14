import { useLayoutEffect, useRef, useState } from "react";
import { Popover } from "@base-ui/react/popover";

import { LeadAppearanceHost } from "@/components/session/LeadAppearance";
import { useLeadAppearanceRequest } from "@/components/session/leadAppearanceRequest";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { dict as english } from "@/lib/i18n/messages/en";
import { LEAD_BOT_KEYS, LEAD_COLOR_KEYS } from "@/lib/leadAvatar";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useLeadAvatarPicks } from "@/sync/lead-avatar-picks";

import { LEAD_FIXTURE_HEIGHT, LEAD_FIXTURE_WIDTH, LEAD_MARK_AT, leadAppearanceHeldSession, leadAppearanceState, leadSession } from "../../../src/ui/lead-appearance.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement, id: string) {
  const sheetRoot = root.querySelector("#mobile-overlay-root");
  const sheet = sheetRoot?.querySelector('[role="dialog"]');
  const popup = root.querySelector('[role="dialog"][data-open]');
  sheet?.setAttribute("data-testid", `${id}-sheet`);
  sheet?.firstElementChild?.querySelector("button")?.setAttribute("data-testid", "panel-close");
  popup?.setAttribute("data-testid", `${id}-popover`);

  const surface = sheet ?? popup;
  const grid = surface?.querySelector(".grid");
  const picker = grid?.parentElement?.parentElement;
  picker?.setAttribute("data-testid", `${id}-picker`);
  picker?.firstElementChild?.firstElementChild?.setAttribute("data-testid", `${id}-picker-color-label`);
  grid?.setAttribute("data-testid", `${id}-picker-symbols`);
  grid?.previousElementSibling?.firstElementChild?.setAttribute("data-testid", `${id}-picker-symbol-label`);
  grid?.previousElementSibling?.querySelector("button")?.setAttribute("data-testid", `${id}-picker-shuffle`);
  grid?.querySelectorAll("button").forEach((button, index) => {
    const key = LEAD_BOT_KEYS[index];
    if (!key) return;
    button.setAttribute("data-testid", `${id}-picker-symbol-${key}`);
    const tooltip = button.getAttribute("aria-describedby");
    if (tooltip) document.getElementById(tooltip)?.setAttribute("data-testid", `${id}-picker-tooltip-${key}`);
  });
  const color = picker?.firstElementChild?.lastElementChild;
  color?.setAttribute("data-testid", `${id}-picker-color`);
  const swatches = ["empty", ...LEAD_COLOR_KEYS.map((key) => `preset-${key}`), "custom"];
  color?.querySelectorAll("button").forEach((button, index) => {
    button.setAttribute("data-testid", `${id}-picker-color-${swatches[index]}`);
  });
  color?.querySelector('[data-slot="input"]')?.setAttribute("data-testid", `${id}-picker-color-hex`);
  root.querySelector("[data-sonner-toast]")?.setAttribute("data-testid", "lead-appearance-error-toast");
}

export function LeadAppearanceFixture() {
  return <I18nProvider><Fixture /></I18nProvider>;
}

function Fixture() {
  const params = new URLSearchParams(location.search);
  const state = leadAppearanceState(params.get("state") ?? (location.hash.slice(1) || params.get("unit") || undefined));
  const { id } = state;
  const anchor = useRef<HTMLButtonElement>(null);
  const [ready, setReady] = useState(false);
  const { t } = useI18n();

  useLayoutEffect(() => {
    const at = anchor.current;
    if (!at) return;
    const previousSurface = window.__OPENCHAMBER_SURFACE__;
    const previousLanguage = useI18nStore.getState();
    const previousEntities = useGlobalSessionsStore.getState().entityById;
    const previousPicks = useLeadAvatarPicks.getState().shown;
    const previousFetch = window.fetch;
    const random = Math.random;
    Math.random = () => 0;
    const hold = (session: typeof leadSession) => {
      useGlobalSessionsStore.setState({ entityById: new Map(useGlobalSessionsStore.getState().entityById).set(session.id, session) });
    };
    const held = leadAppearanceHeldSession(state);
    if (held) hold(held);
    const shown = state.shownAvatar;
    if (shown) {
      useLeadAvatarPicks.setState({ shown: new Map(previousPicks).set(leadSession.id, { avatar: shown, isCurrent: () => true }) });
    }
    window.__OPENCHAMBER_SURFACE__ = state.surface === "mobile" ? "mobile" : "desktop";
    useI18nStore.setState({ locale: state.locale ?? "en", dictionary: state.locale ? arabic : english });
    window.fetch = (resource, init) => {
      const url = new URL(resource instanceof Request ? resource.url : resource, location.href);
      if (url.pathname !== "/api/openchamber/control" || init?.method !== "POST") return previousFetch(resource, init);
      if (!useGlobalSessionsStore.getState().entityById.has(leadSession.id)) hold(leadSession);
      return Promise.resolve(state.fail ? Response.json({}, { status: 500 }) : Response.json({}));
    };
    at.focus();
    useLeadAppearanceRequest.setState({
      request: state.request === "none" ? null : {
        session: leadSession,
        markAt: LEAD_MARK_AT,
        anchor: state.surface === "unanchored" ? null : { at, side: state.side ?? "bottom" },
        isCurrent: () => state.request !== "stale",
      },
    });
    setReady(true);
    return () => {
      useLeadAppearanceRequest.setState({ request: null });
      useLeadAvatarPicks.setState({ shown: previousPicks });
      useGlobalSessionsStore.setState({ entityById: previousEntities });
      useI18nStore.setState({ locale: previousLanguage.locale, dictionary: previousLanguage.dictionary });
      window.__OPENCHAMBER_SURFACE__ = previousSurface;
      window.fetch = previousFetch;
      Math.random = random;
    };
  }, [state]);

  return (
    <TooltipProvider>
      <div style={{ padding: 16 }}>
        <div data-testid={`${id}-frame`} style={{
          width: (state.surface || state.fail ? innerWidth : state.width ?? LEAD_FIXTURE_WIDTH) - 32,
          height: (state.surface || state.fail ? innerHeight : LEAD_FIXTURE_HEIGHT) - 32,
        }}>
          <button ref={anchor} type="button" data-testid={`${id}-anchor`} aria-label={t("sessions.leadAppearance.title")} className="block h-6 w-24 rounded-md bg-muted" />
        </div>
      </div>
      <div id="mobile-overlay-root" />
      {ready ? (
        <Popover.Root>
          <Popover.Portal keepMounted container={document.getElementById("fixture")}>
            <LeadAppearanceHost />
            {state.fail ? <Toaster /> : null}
          </Popover.Portal>
        </Popover.Root>
      ) : null}
      <Tagger apply={(root) => tag(root, id)} />
    </TooltipProvider>
  );
}
