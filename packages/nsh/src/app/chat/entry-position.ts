import { effect, platform, signal, untracked } from "nsh";
import type { Accessor } from "nsh";

import { beginSessionVisit, endSessionVisitSoon } from "@/sync/session-unread";

import { markMessageFocusShown, peekMessageFocus, settleMessageFocus } from "../../chat/message-focus";
import {
  opensAtUnreadStart,
  readSessionScrollPosition,
  rememberOutgoingSessionScrollPosition,
  sessionScrollKey,
  UNREAD_REPLY_TOP_GAP,
} from "../../chat/open-position";
import type { ListPosition, RowAnchor } from "../../chat/open-position";
import type { TranscriptView } from "../../chat/Transcript";
import { phoneSurface } from "../../host/phone-surface";
import { t } from "../../lib/i18n";
import type { createTranscriptStore } from "../../stores/transcript";
import { toast } from "../../ui/toast";
import { unreadReplyStart } from "../../ui/unread-reply-start";
import type { ChatData } from "./chat-data";
import { startVisit, type Visit } from "./visit-baseline";
import { createMessageLoad, loadOlderUntil, nextFrame, type MessageLoadOutcome } from "./load-until";

const REMEMBERED_OLDER_PAGES = 3;
const REMEMBERED_PLACE_WAIT_MS = 800;
const LATE_REPLY_STILL_FRAMES = 3;
const LATE_REPLY_MAX_FRAMES = 30;

let openedSincePageLoad = false;

const samePlace = (one: ListPosition | null, other: ListPosition | null) =>
  one?.index === other?.index && Math.abs((one?.offset ?? 0) - (other?.offset ?? 0)) <= 0.5;

async function endOnceLaidOut(endPosition: () => Promise<ListPosition | null>, isCurrent: () => boolean): Promise<ListPosition | null> {
  let end = await endPosition();
  for (let frames = 0, still = 0; frames < LATE_REPLY_MAX_FRAMES && still < LATE_REPLY_STILL_FRAMES && isCurrent(); frames += 1) {
    await nextFrame();
    const next = await endPosition();
    still = samePlace(end, next) ? still + 1 : 0;
    end = next;
  }
  return end;
}

type Entry = { sessionId: string; key: string; decided: boolean; replyIsNew: boolean | undefined; visit?: Visit; taken?: boolean; older?: "reading" | "read"; replyArrivedLate?: boolean; replyWaitOver?: boolean; takesLateReply?: boolean };
type MessageLink = NonNullable<ReturnType<typeof peekMessageFocus>>;

export function createEntryPosition(input: {
  data: Pick<ChatData, "persisted" | "wasReadAhead" | "sessions" | "opened" | "loadOlder" | "checkMessage">;
  transcript: Pick<
    ReturnType<typeof createTranscriptStore>,
    "rows" | "running" | "unreadReply" | "lastReplyUnfinished" | "indexOfRowKey" | "indexOfAnchor" | "rowOfMessage" | "firstMessageId" | "scrollToEnd"
  >;
  sessionId: () => string | null;
  directory: () => string | null;
  view: () => Pick<TranscriptView, "endPosition" | "scrollToRow" | "holdAnchor" | "anchor" | "atEnd"> | null;
  hasLayout: Accessor<boolean>;
  hasOlder: Accessor<boolean>;
  loaded: Accessor<boolean>;
}) {
  const { data, transcript, hasOlder } = input;
  let entry: Entry | null = null;
  let linkShowing: MessageLink | null = null;
  const search = createMessageLoad();
  let olderRequest: { sessionId: string; result: Promise<void> } | null = null;
  const findingPlace = signal(false);
  const needsHistory = signal(false);
  let waitTimer: ReturnType<typeof setTimeout> | undefined;

  const showRows = () => {
    clearTimeout(waitTimer);
    waitTimer = undefined;
    findingPlace.set(false);
  };
  const placeWithoutLateReply = () => {
    if (!entry?.replyArrivedLate || entry.decided) return;
    entry.replyWaitOver = true;
    show();
  };
  const showRowsInTime = () => {
    if (findingPlace() && waitTimer === undefined) waitTimer = setTimeout(() => {
      placeWithoutLateReply();
      showRows();
    }, REMEMBERED_PLACE_WAIT_MS);
  };
  const showRowsWhenSettled = (current: Entry) => {
    if (findingPlace()) void nextFrame().then(nextFrame).then(() => {
      if (entry === current) showRows();
    });
  };

  const rememberPosition = () => {
    const view = input.view();
    if (entry?.decided && view && !findingPlace()) rememberOutgoingSessionScrollPosition(entry.key, view.atEnd(), view.anchor());
  };
  const leave = () => {
    if (!entry) return;
    endSessionVisitSoon(entry.sessionId);
    rememberPosition();
  };

  const loadOlder = (sessionId: string): Promise<void> => {
    if (olderRequest?.sessionId === sessionId) return olderRequest.result;
    if (!data.loadOlder) return Promise.resolve();
    const request = { sessionId, result: data.loadOlder(sessionId).finally(() => {
      if (olderRequest === request) olderRequest = null;
    }) };
    olderRequest = request;
    return request.result;
  };

  const loadUntil = (isShown: () => boolean, maxPages: number, isCurrent: () => boolean) => loadOlderUntil({
    sessionId: input.sessionId,
    waiting: () => data.opened().cacheOnly === true || data.opened().loadingOlder === true,
    hasOlder,
    loadOlder,
    firstMessageId: transcript.firstMessageId,
  }, isShown, maxPages, isCurrent);

  const showLinkedMessage = async (link: MessageLink, current: Entry) => {
    const { messageId } = link;
    const isCurrent = () => linkShowing === link && entry === current && input.sessionId() === current.sessionId
      && peekMessageFocus(current.sessionId) === link;
    const isShown = () => messageId !== null && transcript.rowOfMessage(messageId) >= 0;
    let found = isShown();
    if (!found && messageId !== null) {
      const state = await data.checkMessage?.(current.sessionId, messageId, input.directory()) ?? "unknown";
      const maxPages = link.source === "link" || state === "exists" ? Infinity : REMEMBERED_OLDER_PAGES;
      found = state !== "missing" && await loadUntil(isShown, maxPages, isCurrent);
    }
    if (!isCurrent()) return;
    const view = input.view();
    const rowKey = found && messageId !== null ? transcript.rows()[transcript.rowOfMessage(messageId)]?.key : undefined;
    if (rowKey !== undefined && messageId !== null && view) {
      view.holdAnchor({ rowKey, messageId, offsetTop: UNREAD_REPLY_TOP_GAP });
      markMessageFocusShown(link);
    } else if (link.source === "guest") {
      transcript.scrollToEnd();
    } else {
      toast.info(t("chat.messageLink.notFound"));
    }
    current.decided = true;
    settleMessageFocus(link);
  };

  const openLink = (link: MessageLink, current: Entry, cacheOnly: boolean) => {
    if (linkShowing === link) return;
    if (cacheOnly && link.messageId !== null && transcript.rowOfMessage(link.messageId) < 0) {
      needsHistory.set(true);
      return;
    }
    search.interrupt();
    linkShowing = link;
    current.taken = true;
    void showLinkedMessage(link, current).finally(() => {
      if (linkShowing === link) linkShowing = null;
      showRowsWhenSettled(current);
    });
  };

  const readBackTo = (remembered: RowAnchor, current: Entry) => {
    current.older = "reading";
    const isCurrent = () => entry === current && !current.taken && !current.decided;
    void loadUntil(() => transcript.indexOfAnchor(remembered) >= 0, REMEMBERED_OLDER_PAGES, isCurrent).then(() => {
      current.older = "read";
      if (isCurrent()) show();
    });
  };

  const visitOf = (current: Entry) => (current.visit ??= startVisit(current.sessionId));

  const awaitsFinishedReply = (since: number | undefined, working: boolean, idle: number | null | undefined) =>
    since !== undefined && !working && (idle ?? 0) > since && transcript.lastReplyUnfinished();

  const keepPlace = () => {
    if (!entry || transcript.rows().length === 0 || peekMessageFocus(entry.sessionId)) return;
    const row = data.sessions().find((candidate) => candidate.id === entry?.sessionId);
    const { since } = visitOf(entry);
    const working = transcript.running() || row?.busy === true;
    if (!transcript.unreadReply(since, working) && !awaitsFinishedReply(since, working, row?.idle)) showRows();
  };

  const showAtEnd = () => {
    if (entry && !entry.decided && findingPlace() && entry.sessionId === input.sessionId() && readSessionScrollPosition(entry.key) === null) keepPlace();
  };

  const show = () => {
    const current = entry;
    const view = input.view();
    if (!current || !view || current.sessionId !== input.sessionId() || !input.hasLayout() || !input.loaded()) return;
    const cacheOnly = data.opened().cacheOnly === true;
    const link = peekMessageFocus(current.sessionId);
    if (link) {
      showRowsInTime();
      openLink(link, current, cacheOnly);
      return;
    }
    const onlyLateReply = current.decided && current.takesLateReply === true && !current.taken;
    if (transcript.rows().length === 0 || (current.decided && !onlyLateReply)) return;
    if (!onlyLateReply) showRowsInTime();
    const { since } = visitOf(current);
    const row = data.sessions().find((candidate) => candidate.id === current.sessionId);
    const working = transcript.running() || row?.busy === true;
    const unread = unreadReplyStart(transcript.unreadReply(since, working), transcript.indexOfRowKey);
    if (onlyLateReply && !unread) return;
    current.takesLateReply = false;
    if (!unread && awaitsFinishedReply(since, working, row?.idle)) {
      current.replyArrivedLate = true;
      if (!current.replyWaitOver) return;
      current.takesLateReply = true;
    }
    const remembered = readSessionScrollPosition(current.key);
    if (unread) {
      current.decided = true;
      const isCurrent = () => entry === current && !current.taken;
      const endPosition = () => view.endPosition(current.replyIsNew);
      const measured = current.replyArrivedLate ? endOnceLaidOut(endPosition, isCurrent) : endPosition();
      void measured.then((end) => {
        if (!isCurrent()) return;
        if (opensAtUnreadStart(unread.index, end)) view.scrollToRow(unread.index, UNREAD_REPLY_TOP_GAP);
        else if (remembered && transcript.indexOfAnchor(remembered) >= 0) view.holdAnchor(remembered);
        showRowsWhenSettled(current);
      });
      return;
    }
    if (working && current.replyIsNew === undefined && !remembered) return;
    const found = remembered !== null && transcript.indexOfAnchor(remembered) >= 0;
    if (remembered && !found) {
      if (current.older === "reading") return;
      if (cacheOnly) {
        needsHistory.set(true);
        void view.endPosition(current.replyIsNew);
        return;
      }
      if (!current.older && hasOlder() && !phoneSurface()) {
        readBackTo(remembered, current);
        return;
      }
    }
    current.decided = true;
    if (remembered && found) view.holdAnchor(remembered);
    else void view.endPosition(current.replyIsNew);
    showRowsWhenSettled(current);
  };

  const loadUntilMessage = (messageId: string, on: MessageLoadOutcome): (() => void) => {
    const current = entry;
    const directory = input.directory();
    if (!current) {
      on.missing();
      return () => undefined;
    }
    if (linkShowing) settleMessageFocus(linkShowing);
    current.taken = true;
    current.decided = true;
    if (data.opened().cacheOnly === true) needsHistory.set(true);
    return search.start(async (isSearching) => {
      const isCurrent = () => isSearching() && entry === current && input.sessionId() === current.sessionId;
      const state = await data.checkMessage?.(current.sessionId, messageId, directory) ?? "unknown";
      return state !== "missing" && loadUntil(() => transcript.rowOfMessage(messageId) >= 0, Infinity, isCurrent);
    }, on);
  };

  return {
    sessionId: () => entry?.sessionId ?? null,
    findingPlace,
    needsHistory,
    enter(sessionId: string) {
      leave();
      search.interrupt();
      showRows();
      beginSessionVisit(sessionId);
      const inMemory = data.persisted === undefined || (openedSincePageLoad && ((input.loaded() && data.opened().cacheOnly !== true) || data.wasReadAhead?.(sessionId) === true));
      entry = { sessionId, key: sessionScrollKey(sessionId, input.directory()), decided: false, replyIsNew: inMemory ? false : undefined };
      openedSincePageLoad = true;
      findingPlace.set(true);
      needsHistory.set(false);
    },
    savedCopy(sessionId: string, saved: boolean) {
      if (entry?.sessionId !== sessionId || entry.replyIsNew !== undefined) return;
      entry.replyIsNew = saved;
      if (!entry.decided) show();
    },
    keepPlace,
    showAtEnd,
    follow() {
      effect(() => {
        transcript.rows();
        data.opened().cacheOnly;
        if (!input.loaded()) return;
        if (platform.os === "web") untracked(showAtEnd);
        if (!input.hasLayout()) return;
        const frame = requestAnimationFrame(() => untracked(show));
        return () => cancelAnimationFrame(frame);
      });
    },
    close() {
      leave();
      search.forget();
      entry = null;
      showRows();
    },
    takeViewport() {
      showRows();
      search.interrupt();
      if (!entry) return;
      entry.decided = true;
      entry.taken = true;
      if (linkShowing) settleMessageFocus(linkShowing);
    },
    rememberPosition,
    hasRememberedPosition() {
      const sessionId = input.sessionId();
      return sessionId !== null && readSessionScrollPosition(sessionScrollKey(sessionId, input.directory())) !== null;
    },
    show,
    loadOlder,
    loadUntilMessage,
  };
}
