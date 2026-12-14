import { createPortal } from "react-dom";

import { SharedPagesList } from "@/components/chat/sharePages/SharedPagesList";
import { useReceivedPagesStore } from "@/components/chat/sharePages/received/receivedPagesStore";
import { hasWaitingAnswers, useWaitingAnswersStore } from "@/components/chat/sharePages/waitingAnswersStore";
import { ensureSpriteSymbol } from "@/components/icon/iconSprite";
import { PauseClock } from "@/components/ui/pause-clock";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";

import { receivedPage, sharedPagesListStates } from "../../../src/ui/shared-pages-list.states";
import { Tagger } from "./tag";

const states = sharedPagesListStates.flat();
type State = (typeof states)[number];

const caseId = new URLSearchParams(location.search).get("sharedPagesCase");
const isolatedCase = states.find(({ id }) => id === caseId);

if (isolatedCase && window.parent !== window) {
  Object.assign(window, { __VSCODE_CONFIG__: {} });
  useI18nStore.setState({ locale: "fr", dictionary: french });
  useWaitingAnswersStore.setState({
    pages: isolatedCase.waitingPages,
    turnedOff: isolatedCase.waitingTurnedOff ?? false,
  });
  useReceivedPagesStore.setState({
    pages: isolatedCase.receivedPages,
    error: isolatedCase.receivedError ?? null,
    turnedOff: isolatedCase.receivedTurnedOff ?? false,
  });
  const fetchFromFrame = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : input;
    if (new URL(url, location.href).pathname === "/api/openchamber/received-pages") {
      return Promise.resolve(Response.json({ pages: [receivedPage] }));
    }
    return fetchFromFrame(input, init);
  };
}

function tagReceived(list: Element | undefined | null, id: string, pages: State["receivedPages"]) {
  list?.setAttribute("data-testid", id);
  if (!list) return;
  const tagRow = (button: Element, index: number) => {
    const page = pages?.[index] ?? receivedPage;
    button.setAttribute("data-testid", `${id}-row-${page.receivedId}`);
  };
  if (list.tagName === "UL") list.querySelectorAll(":scope > li > button").forEach(tagRow);
  else list.querySelectorAll(":scope > ul > li > button").forEach(tagRow);
  list.querySelector(":scope > span > button")?.setAttribute("data-testid", `${id}-retry`);
}

function tagFrames(root: HTMLElement) {
  const frames = states.map((state) => ({
    state,
    frame: root.querySelector(`[data-shared-pages-frame="${state.id}"]`),
  }));
  if (frames.some(({ frame }) => !frame?.firstElementChild?.firstElementChild)) return;
  for (const { state, frame } of frames) {
    const { id } = state;
    frame?.setAttribute("data-testid", `${id}-frame`);
    const list = frame?.firstElementChild?.firstElementChild;
    if (!hasWaitingAnswers({ pages: state.waitingPages, turnedOff: state.waitingTurnedOff ?? false, error: null })) {
      tagReceived(list, id, state.receivedPages);
      continue;
    }

    list?.setAttribute("data-testid", id);
    const waiting = list?.firstElementChild;
    waiting?.setAttribute("data-testid", `${id}-waiting`);
    waiting?.querySelectorAll(":scope > ul > li").forEach((row, index) => {
      const page = state.waitingPages?.[index];
      if (!page) return;
      const pageId = `${page.sessionId}-${page.callId}`;
      row.setAttribute("data-testid", `${id}-waiting-row-${pageId}`);
      row.querySelector(":scope > div > button")?.setAttribute("data-testid", `${id}-waiting-open-${pageId}`);
    });
    tagReceived(waiting?.nextElementSibling, `${id}-received`, state.receivedPages);
  }
}

export function SharedPagesListFixture() {
  if (isolatedCase && window.parent !== window) {
    const frame = window.parent.document.querySelector(`[data-shared-pages-frame="${isolatedCase.id}"]`);
    if (!frame) return null;
    return createPortal(
      <div style={{ display: "contents" }}>
        <I18nProvider>
          <PauseClock paused>
            <SharedPagesList onOpenReceived={() => undefined} onOpenSession={() => undefined} />
          </PauseClock>
        </I18nProvider>
      </div>,
      frame,
    );
  }

  ensureSpriteSymbol("pages");
  const scheme = new URLSearchParams(location.search).get("scheme");
  return (
    <div lang="fr" style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {sharedPagesListStates.map((column) => (
        <div key={column[0].id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
          {column.map(({ id, width, direction }) => (
            <div key={id} dir={direction ?? "ltr"} data-shared-pages-frame={id} style={{ width }} />
          ))}
        </div>
      ))}
      {states.map(({ id }) => (
        <iframe key={id} title={id} hidden src={`?unit=shared-pages-list&scheme=${scheme}&sharedPagesCase=${id}`} />
      ))}
      <Tagger apply={tagFrames} />
    </div>
  );
}
