import { effect, platform, signal, untracked } from "nsh";
import type { Accessor } from "nsh";

import { beginSessionVisit, endSessionVisitSoon, readVisitBaseline } from "@/sync/session-unread";

import { markMessageFocusShown, peekMessageFocus, settleMessageFocus } from "../../chat/message-focus";
import {
  opensAtUnreadStart,
  readSessionScrollPosition,
  rememberOutgoingSessionScrollPosition,
  sessionScrollKey,
  UNREAD_REPLY_TOP_GAP,
} from "../../chat/open-position";
import type { RowAnchor } from "../../chat/open-position";
import type { TranscriptView } from "../../chat/Transcript";
import { phoneSurface } from "../../host/phone-surface";
import { t } from "../../lib/i18n";
import type { createTranscriptStore } from "../../stores/transcript";
import { toast } from "../../ui/toast";
import { unreadReplyStart } from "../../ui/unread-reply-start";
import type { ChatData } from "./chat-data";

const REMEMBERED_OLDER_PAGES = 3;
const REMEMBERED_PLACE_WAIT_MS = 800;
const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

type Entry = { sessionId: string; key: string; decided: boolean; visit?: { since: number | undefined }; taken?: boolean; older?: "reading" | "read" };
type MessageLink = NonNullable<ReturnType<typeof peekMessageFocus>>;

export function createEntryPosition(input: {
  data: Pick<ChatData, "sessions" | "opened" | "loadOlder" | "checkMessage">;
  transcript: Pick<
    ReturnType<typeof createTranscriptStore>,
    "rows" | "running" | "unreadReply" | "indexOfRowKey" | "indexOfAnchor" | "rowOfMessage" | "firstMessageId" | "scrollToEnd"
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
  let olderRequest: { sessionId: string; result: Promise<void> } | null = null;
  const findingPlace = signal(false);
  const needsHistory = signal(false);
  let waitTimer: ReturnType<typeof setTimeout> | undefined;

  const showRows = () => {
    clearTimeout(waitTimer);
    waitTimer = undefined;
    findingPlace.set(false);
  };
  const showRowsInTime = () => {
    if (findingPlace() && waitTimer === undefined) waitTimer = setTimeout(showRows, REMEMBERED_PLACE_WAIT_MS);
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

  const loadOlderUntil = async (isShown: () => boolean, maxPages: number, isCurrent: () => boolean): Promise<boolean> => {
    const sessionId = input.sessionId();
    for (let pages = 0; isCurrent(); pages += 1) {
      if (isShown()) return true;
      if (!sessionId || pages >= maxPages || !hasOlder()) return false;
      const first = transcript.firstMessageId();
      try {
        await loadOlder(sessionId);
      } catch (error) {
        console.warn("[history] Could not load older messages:", error);
        return false;
      }
      await nextFrame();
      if (transcript.firstMessageId() === first) return isCurrent() && isShown();
    }
    return false;
  };

  const showLinkedMessage = async (link: MessageLink, current: Entry) => {
    const { messageId } = link;
    const isCurrent = () => linkShowing === link && entry === current && input.sessionId() === current.sessionId
      && peekMessageFocus(current.sessionId) === link;
    const isShown = () => messageId !== null && transcript.rowOfMessage(messageId) >= 0;
    let found = isShown();
    if (!found && messageId !== null) {
      const state = await data.checkMessage?.(current.sessionId, messageId, input.directory()) ?? "unknown";
      const maxPages = link.source === "link" || state === "exists" ? Infinity : REMEMBERED_OLDER_PAGES;
      found = state !== "missing" && await loadOlderUntil(isShown, maxPages, isCurrent);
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
    void loadOlderUntil(() => transcript.indexOfAnchor(remembered) >= 0, REMEMBERED_OLDER_PAGES, isCurrent).then(() => {
      current.older = "read";
      if (isCurrent()) show();
    });
  };

  const visitOf = (current: Entry) => (current.visit ??= { since: readVisitBaseline(current.sessionId) });

  const keepPlace = () => {
    if (!entry || transcript.rows().length === 0 || peekMessageFocus(entry.sessionId)) return;
    const row = data.sessions().find((candidate) => candidate.id === entry?.sessionId);
    if (!transcript.unreadReply(visitOf(entry).since, transcript.running() || row?.busy === true)) showRows();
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
    if (transcript.rows().length === 0 || current.decided) return;
    showRowsInTime();
    const { since } = visitOf(current);
    const row = data.sessions().find((candidate) => candidate.id === current.sessionId);
    const working = transcript.running() || row?.busy === true;
    const unread = unreadReplyStart(transcript.unreadReply(since, working), transcript.indexOfRowKey);
    const remembered = readSessionScrollPosition(current.key);
    if (unread) {
      current.decided = true;
      void view.endPosition().then((end) => {
        if (entry !== current || current.taken) return;
        if (opensAtUnreadStart(unread.index, end)) view.scrollToRow(unread.index, UNREAD_REPLY_TOP_GAP);
        else if (remembered && transcript.indexOfAnchor(remembered) >= 0) view.holdAnchor(remembered);
        showRowsWhenSettled(current);
      });
      return;
    }
    const found = remembered !== null && transcript.indexOfAnchor(remembered) >= 0;
    if (remembered && !found) {
      if (current.older === "reading") return;
      if (cacheOnly) {
        needsHistory.set(true);
        void view.endPosition();
        return;
      }
      if (!current.older && hasOlder() && !phoneSurface()) {
        readBackTo(remembered, current);
        return;
      }
    }
    current.decided = true;
    if (remembered && found) view.holdAnchor(remembered);
    else void view.endPosition();
    showRowsWhenSettled(current);
  };

  return {
    sessionId: () => entry?.sessionId ?? null,
    findingPlace,
    needsHistory,
    enter(sessionId: string) {
      leave();
      showRows();
      beginSessionVisit(sessionId);
      entry = { sessionId, key: sessionScrollKey(sessionId, input.directory()), decided: false };
      findingPlace.set(true);
      needsHistory.set(false);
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
      entry = null;
      showRows();
    },
    takeViewport() {
      showRows();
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
  };
}
