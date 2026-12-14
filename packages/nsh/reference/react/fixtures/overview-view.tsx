import { useCallback } from "react";

import { useReceivedPagesStore } from "@/components/chat/sharePages/received/receivedPagesStore";
import { OverviewPage } from "@/components/overview/OverviewView";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useGlobalBlockingRequestsStore } from "@/sync/global-blocking-requests";

import { OVERVIEW_QUESTION, overviewSessions, overviewVariantOf, overviewViewStates, overviewWaitingPage } from "../../../src/ui/overview-view.states";
import { PortalsInFixture } from "./portals";
import { Tag, Tagger } from "./tag";

const ignore = () => undefined;
let prepared = false;

const variant = () => overviewVariantOf(new URLSearchParams(location.search).get("variant"));

function prepare() {
  if (prepared) return;
  prepared = true;
  const shown = variant();
  const original = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    if (url.pathname.startsWith("/api/")) return Response.json({});
    return original(input, init);
  };
  if (shown === "loading" || shown === "loading-pages") useGlobalSessionsStore.getState().applySnapshot([], [], "loading");
  else if (shown === "calm") useGlobalSessionsStore.getState().applySnapshot([overviewSessions.quiet], [], "ready");
  else useGlobalSessionsStore.getState().applySnapshot(Object.values(overviewSessions), [], "ready");
  useGlobalBlockingRequestsStore.setState({
    bySession: new Map([[overviewSessions.asking.id, { directory: "/repo", permissions: [], forms: [{ id: "f", sessionID: overviewSessions.asking.id, title: OVERVIEW_QUESTION }], pages: [] }]]),
  });
  const page = {
    receivedId: overviewWaitingPage.receivedId, shareId: "share", host: "share.openchamber.dev", title: overviewWaitingPage.title,
    status: "open" as const, kind: "plan", opened: true, wantsAnswer: true, expiresAt: null, attemptsLeft: null,
    createdAt: overviewWaitingPage.createdAt, answer: null, via: "account" as const,
    sender: { label: overviewWaitingPage.senderLabel, contact: "confirmed" as const, safetyCode: "", previousSafetyCode: null, accountId: null, root: null },
  };
  const pages = shown === "loading" || shown === "calm" ? [] : [page];
  useReceivedPagesStore.setState({ pages, waitingForAnswer: pages });
}

function tagParts(root: HTMLElement, translate: Translate) {
  for (const { id } of overviewViewStates) {
    const page = root.querySelector(`[data-testid="${id}"]`);
    if (!page) continue;
    page.querySelectorAll("section").forEach((section, index) => {
      section.setAttribute("data-testid", `${id}-${["waiting", "done"][index] ?? `section-${index}`}`);
    });
    for (const session of Object.values(overviewSessions)) {
      page.querySelectorAll("button").forEach((button) => {
        if (!button.textContent?.startsWith(session.title)) return;
        const row = button.parentElement;
        row?.setAttribute("data-testid", `${id}-row-${session.id}`);
        button.setAttribute("data-testid", `${id}-row-${session.id}-open`);
        const actions = row?.lastElementChild?.querySelectorAll("button") ?? [];
        actions.forEach((action) => {
          const label = action.textContent ?? "";
          if (label === translate("overview.action.done")) action.setAttribute("data-testid", `${id}-done-${session.id}`);
          else if (label === translate("overview.action.open") || label === translate("overview.action.answer")) action.setAttribute("data-testid", `${id}-open-${session.id}`);
        });
      });
    }
    page.querySelectorAll("button").forEach((button) => {
      if (button.textContent?.startsWith(overviewWaitingPage.title)) {
        button.setAttribute("data-testid", `${id}-page-${overviewWaitingPage.receivedId}-open`);
        button.parentElement?.setAttribute("data-testid", `${id}-page-${overviewWaitingPage.receivedId}`);
      }
      if (button.textContent === translate("overview.action.doneAll")) button.setAttribute("data-testid", `${id}-done-all`);
    });
    const counts = page.querySelector("div.flex-wrap.items-baseline");
    counts?.setAttribute("data-testid", `${id}-counts`);
    counts?.querySelectorAll(":scope > button").forEach((button, index) => {
      const section = COUNT_IDS[index];
      if (section) button.setAttribute("data-testid", `${id}-count-${section}`);
    });
  }
  const dialog = root.querySelector('[role="dialog"]');
  if (dialog) {
    dialog.setAttribute("data-testid", "overview-view-page-bulk");
    dialog.querySelectorAll("button").forEach((button) => {
      const label = button.textContent ?? "";
      if (label === translate("dialog.common.actions.cancel")) button.setAttribute("data-testid", "overview-view-page-bulk-cancel");
      else if (label === translate("overview.action.done")) button.setAttribute("data-testid", "overview-view-page-bulk-confirm");
      else if (button.hasAttribute("aria-expanded")) button.setAttribute("data-testid", "overview-view-page-bulk-left-out");
    });
  }
}

type Translate = ReturnType<typeof useI18n>["t"];

const COUNT_IDS = ["waiting", "done"] as const;

function TagAll() {
  const { t } = useI18n();
  const apply = useCallback((root: HTMLElement) => tagParts(root, t), [t]);
  return <Tagger apply={apply} />;
}

export function OverviewPageFixture() {
  prepare();
  return (
    <I18nProvider>
      <TooltipProvider>
        <PortalsInFixture />
        <TagAll />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {overviewViewStates.map(({ id, layout, width, height, direction }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, height, position: "relative", overflow: "hidden" }}>
              <Tag id={id}>
                <OverviewPage layout={layout} onLeave={ignore} />
              </Tag>
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
