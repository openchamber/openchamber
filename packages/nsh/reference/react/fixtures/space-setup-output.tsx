import { useLayoutEffect, useState } from "react";
import { z } from "zod";

import { SpaceSetupOutputDialog } from "@/components/session/spaces/SpaceSetupOutput";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
import { useUIStore } from "@/stores/useUIStore";

import {
  BLOCKED_DOMAINS,
  DOMAIN_ERROR,
  FIRST_DOMAIN,
  READ_ERROR,
  SECOND_DOMAIN,
  setupFixtureAliases,
  setupFixtureState,
  SPACE_ID,
} from "../../../src/ui/space-setup-output.states";

type State = ReturnType<typeof setupFixtureState>;

const ROUTE = "/api/openchamber/spaces";
const domainRequest = z.object({ domain: z.string() });
const fixtureError = (message: string) => Response.json({ code: "fixture_error", message }, { status: 500 });

function serveSpace(state: State) {
  const original = window.fetch;
  let entry = state.entry;
  const records = state.journal === "ready" ? BLOCKED_DOMAINS.map((host, index) => ({
    at: `2026-09-27T10:00:0${index + 1}.000Z`,
    listener: "corridor",
    host,
    port: 443,
    decision: "deny:not-on-allowlist",
  })) : [];
  const pending = (signal?: AbortSignal | null) => new Promise<Response>((_resolve, reject) => {
    if (signal?.aborted) reject(signal.reason);
    else signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
  });

  window.fetch = async (request, init) => {
    const url = new URL(request instanceof Request ? request.url : request, location.href);
    const path = url.pathname;
    const method = init?.method ?? (request instanceof Request ? request.method : "GET");
    if (path === `${ROUTE}/${SPACE_ID}/setup` && method === "GET") {
      if (state.response === "failed") return fixtureError(READ_ERROR);
      return state.response ? Response.json(state.response) : pending(init?.signal);
    }
    if (path === `${ROUTE}/${SPACE_ID}/journal`) {
      if (state.journal === "loading") return pending(init?.signal);
      if (state.journal === "failed") return fixtureError("The journal is unavailable.");
      return Response.json({ records, dropped: 0, since: "2026-09-27T10:00:00.000Z" });
    }
    if (path === `${ROUTE}/${SPACE_ID}/network/domains` && method === "POST") {
      const body = domainRequest.safeParse(await new Request(request instanceof Request ? request : url, init).json());
      if (!body.success) return fixtureError(DOMAIN_ERROR);
      const { domain } = body.data;
      if (state.domainState === "opening") return pending();
      if (state.domainState === "failed" || domain === SECOND_DOMAIN) return fixtureError(DOMAIN_ERROR);
      if (domain === FIRST_DOMAIN && entry?.network) {
        entry = { ...entry, network: { ...entry.network, domains: [...entry.network.domains, domain] } };
        return Response.json({ network: entry.network });
      }
      return fixtureError(DOMAIN_ERROR);
    }
    if (path === ROUTE) return Response.json({ spaces: entry ? [entry] : [] });
    return original(request, init);
  };

  return {
    reset() {
      entry = state.entry;
      useSpacesStore.setState({ journey: entry ? new Map([[entry.id, entry]]) : null });
    },
    restore() {
      window.fetch = original;
    },
  };
}

function tag(element: Element | undefined | null, id: string) {
  element?.setAttribute("data-testid", id);
}

function label(frame: HTMLElement, state: State) {
  const id = state.id;
  const overlay = frame.querySelector("#mobile-overlay-root > [role=dialog]");
  const popup = state.mobile ? overlay?.firstElementChild : frame.querySelector('[data-slot="dialog-content"]');
  if (!popup) return;
  if (state.mobile) {
    const [header, content, footer] = popup.children;
    tag(overlay, "panel-overlay");
    tag(popup, "panel-sheet");
    tag(header, "panel-header");
    tag(header?.querySelector("h2"), "panel-title");
    tag(header?.querySelector("button"), "panel-close");
    tag(content, "panel-content");
    tag(footer, "panel-footer");
  } else {
    tag(popup, id);
    tag(frame.querySelector('[data-slot="dialog-overlay"]'), `${id}-backdrop`);
    tag(popup.querySelector('[data-slot="dialog-title"]'), `${id}-title`);
  }
  const body = popup.querySelector(".gap-3.min-w-0");
  tag(body?.firstElementChild, `${id}-description`);
  const output = body?.querySelector("pre");
  tag(output?.parentElement, `${id}-output`);
  const summary = output?.parentElement?.parentElement;
  tag(summary?.querySelector(".typography-micro"), `${id}-command`);
  const notes = summary?.querySelectorAll(".typography-meta");
  if (state.response && state.response !== "failed" && !state.response.output) tag(notes?.[0], `${id}-empty`);
  if (state.response && state.response !== "failed" && state.response.setup?.state === "failed" && state.response.setup.timedOut) {
    tag(notes?.[notes.length - 1], `${id}-timeout`);
  }
  const status = body?.querySelector("p:not(:first-child)");
  if (state.response === undefined) tag(status, `${id}-reading`);
  if (state.response === "failed" && status?.className.includes("--status-error")) tag(status, `${id}-read-error`);
  const list = body?.querySelector("ul");
  tag(list?.parentElement, `${id}-blocked`);
  list?.querySelectorAll("li").forEach((row) => {
    const domain = row.querySelector(".font-mono")?.textContent;
    if (!domain) return;
    const rowId = `${id}-blocked-${domain}`;
    tag(row, rowId);
    tag(row.querySelector("button"), `${rowId}-allow`);
    tag(row.querySelector("button svg"), `${rowId}-spinner`);
    tag(row.querySelector(".text-status-error"), `${rowId}-error`);
    tag(row.querySelector(":scope > span"), `${rowId}-allowed`);
  });
  const [retry, close] = popup.querySelectorAll(state.mobile ? '[data-testid="panel-footer"] button' : '[data-slot="dialog-footer"] button');
  tag(retry, `${id}-retry`);
  tag(close, `${id}-close`);
}

function SpaceSetupFixtureContent({ state, reopen }: { state: State; reopen: () => void }) {
  const closed = useSpacesStore((store) => store.setupOutputDialog === null);
  return (
    <>
      {closed ? <Button data-testid={`${state.id}-trigger`} size="sm" variant="outline" onClick={reopen}>Show setup output</Button> : null}
      <SpaceSetupOutputDialog />
    </>
  );
}

export function SpaceSetupOutputDialogFixture() {
  const params = new URLSearchParams(location.search);
  const state = setupFixtureState(params.get("case") ?? params.get("state") ?? (location.hash.slice(1) || params.get("unit") || undefined));
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [reopen, setReopen] = useState<(() => void) | null>(null);

  useLayoutEffect(() => {
    const server = serveSpace(state);
    const previousMobile = useUIStore.getState().isMobile;
    const previousJourney = useSpacesStore.getState().journey;
    const previousDialog = useSpacesStore.getState().setupOutputDialog;
    const { locale, dictionary, setLocale } = useI18nStore.getState();
    let mounted = true;
    const open = () => {
      server.reset();
      useSpacesStore.getState().openSetupOutputDialog(SPACE_ID);
    };
    useUIStore.setState({ isMobile: state.mobile === true });
    void setLocale(state.locale ?? "en").then(() => {
      if (!mounted) return;
      if (state.closed) useSpacesStore.getState().closeSetupOutputDialog();
      else open();
      setReopen(() => open);
    });
    return () => {
      mounted = false;
      server.restore();
      useUIStore.setState({ isMobile: previousMobile });
      useSpacesStore.setState({ setupOutputDialog: previousDialog, journey: previousJourney });
      useI18nStore.setState({ locale, dictionary });
    };
  }, [state]);

  useLayoutEffect(() => {
    if (!frame || !reopen) return;
    let started = false;
    const apply = () => {
      label(frame, state);
      if (started || !state.domainState) return;
      const button = frame.querySelector<HTMLButtonElement>(`[data-testid="${state.id}-blocked-${FIRST_DOMAIN}-allow"]`);
      if (!button) return;
      started = true;
      button.click();
    };
    const observer = new MutationObserver(apply);
    observer.observe(frame, { childList: true, subtree: true });
    apply();
    return () => observer.disconnect();
  }, [frame, reopen, state]);

  return (
    <div
      ref={setFrame}
      data-testid={reopen ? `${state.id}-frame` : undefined}
      dir={state.locale === "ar" ? "rtl" : "ltr"}
      style={{ width: "100vw", height: "100vh", position: "relative", transform: "translateZ(0)", overflow: "hidden", padding: 16 }}
    >
      <div id="mobile-overlay-root" />
      {frame && reopen ? (
        <I18nProvider>
          <OverlayContainerContext.Provider value={frame}>
            <SpaceSetupFixtureContent state={state} reopen={reopen} />
          </OverlayContainerContext.Provider>
        </I18nProvider>
      ) : null}
    </div>
  );
}

export const spaceSetupOutputFixtures = setupFixtureAliases.map((id) => [id, SpaceSetupOutputDialogFixture] as const);
