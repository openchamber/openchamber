import { useState } from "react";
import { createPortal } from "react-dom";

import { ReceivedPageRow, ReceivedPagesList } from "@/components/chat/sharePages/received/ReceivedPagesList";
import { useReceivedPagesStore } from "@/components/chat/sharePages/received/receivedPagesStore";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";

import {
  receivedPageRowStates,
  receivedPagesFeeds,
  receivedPagesListStates,
  receivedPagesMessageStates,
  RECEIVED_PAGES_LOCALE,
  recoveredPage,
} from "../../../src/ui/received-pages-list.states";
import { Tagger } from "./tag";

const listFrames = [...receivedPagesMessageStates, ...receivedPagesListStates];
const feeds = [...new Set(listFrames.map(({ feed }) => feed))];

function tag(root: HTMLElement) {
  if (!listFrames.every(({ id }) => root.querySelector(`#${id}-frame [data-feed-mounted]`))) return;
  for (const { id, feed, captioned } of listFrames) {
    const frame = root.querySelector(`#${id}-frame`);
    const body = frame?.firstElementChild;
    frame?.setAttribute("data-testid", `${id}-frame`);
    if (!body || body.hasAttribute("data-feed-mounted")) continue;
    body.setAttribute("data-testid", id);
    const list = captioned ? body.querySelector("ul") : body.matches("ul") ? body : null;
    if (captioned) {
      list?.setAttribute("data-testid", `${id}-list`);
      body.querySelector("h3")?.setAttribute("data-testid", `${id}-caption`);
    }
    const pages = receivedPagesFeeds[feed].pages ?? [recoveredPage];
    list?.querySelectorAll(":scope > li > button").forEach((button, index) => {
      button.setAttribute("data-testid", `${id}-${pages[index].receivedId}`);
    });
    if (!list) body.querySelector("button")?.setAttribute("data-testid", `${id}-retry`);
  }
  for (const { id } of receivedPageRowStates) {
    const frame = root.querySelector(`#${id}-frame`);
    frame?.setAttribute("data-testid", `${id}-frame`);
    frame?.querySelector("button")?.setAttribute("data-testid", id);
  }
}

function stubRetry() {
  const fetchOther = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    return url.pathname === "/api/openchamber/received-pages"
      ? Promise.resolve(Response.json({ pages: [recoveredPage] }))
      : fetchOther(input, init);
  };
}

function Localized({ children }: { children: React.ReactNode }) {
  useState(() => useI18nStore.setState({ locale: RECEIVED_PAGES_LOCALE, dictionary: french }));
  return <I18nProvider>{children}</I18nProvider>;
}

function Feed({ feed }: { feed: keyof typeof receivedPagesFeeds }) {
  useState(() => {
    Object.assign(window, { __VSCODE_CONFIG__: {} });
    useReceivedPagesStore.setState(receivedPagesFeeds[feed]);
    if (feed === "error") stubRetry();
  });
  const parentDocument = window.frameElement?.ownerDocument;
  return (
    <Localized>
      {listFrames.filter((state) => state.feed === feed).map(({ id, captioned }) => {
        const target = parentDocument?.getElementById(`${id}-frame`);
        return target ? createPortal(
          <>
            <ReceivedPagesList captioned={captioned} onOpen={() => undefined} />
            <span hidden data-feed-mounted="" />
          </>,
          target,
          id,
        ) : null;
      })}
    </Localized>
  );
}

const column = { display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8 } as const;
const frames = (states: typeof receivedPagesListStates) => states.map(({ id, width, height }) => (
  <div key={id} id={`${id}-frame`} style={{ width, height }} />
));

export function ReceivedPagesListFixture() {
  const url = new URL(window.location.href);
  const feed = feeds.find((name) => name === url.searchParams.get("feed"));
  if (feed && window.frameElement) return <Feed feed={feed} />;

  return (
    <Localized>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16 }}>
        <style>{`#received-pages-list-loading-frame [data-busy-dots] > .invisible { visibility: visible; opacity: 0; }`}</style>
        <Tagger apply={tag} />
        <div style={column}>{frames(receivedPagesMessageStates)}</div>
        <div style={column}>{frames(receivedPagesListStates)}</div>
        <div style={column}>
          {receivedPageRowStates.map(({ id, width, direction, page }) => (
            <ul
              key={id}
              id={`${id}-frame`}
              dir={direction}
              style={{ width }}
              ref={(node) => {
                if (direction === "rtl") node?.style.setProperty("--oc-ui-start", "right");
              }}
            >
              <ReceivedPageRow page={page} onOpen={() => undefined} />
            </ul>
          ))}
        </div>
        {feeds.map((name) => {
          url.searchParams.set("feed", name);
          return <iframe key={name} title={name} src={url.href} hidden />;
        })}
      </div>
    </Localized>
  );
}
