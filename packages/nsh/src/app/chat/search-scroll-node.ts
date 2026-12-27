import type { Accessor } from "nsh";

import { UNREAD_REPLY_TOP_GAP } from "../../chat/open-position";
import type { TranscriptView } from "../../chat/Transcript";
import type { createTranscriptStore } from "../../stores/transcript";
import type { ChatSearchBarProps } from "../../ui/chat-search-bar";
import type { createEntryPosition } from "./entry-position";

export type SearchScrollNode = NonNullable<ChatSearchBarProps["scrollNode"]>;
type SearchRequest = Parameters<SearchScrollNode["showSearchMatch"]>[0];

const noop = () => undefined;

export function createSearchScrollNode(input: {
  transcript: ReturnType<typeof createTranscriptStore>;
  sessionId: Accessor<string | null>;
  view: () => TranscriptView | null;
  loadUntilMessage: ReturnType<typeof createEntryPosition>["loadUntilMessage"];
}): SearchScrollNode {
  const { transcript } = input;

  const showMessageOf = (request: SearchRequest) => {
    const messageId = request.target.messageId;
    const row = transcript.rowOfMessage(messageId);
    const rowKey = row >= 0 ? transcript.rows()[row]?.key : undefined;
    if (rowKey === undefined) return;
    request.takeViewport();
    const view = input.view();
    if (view) view.holdAnchor({ rowKey, messageId, offsetTop: UNREAD_REPLY_TOP_GAP });
    else transcript.scrollToRowAt(row, UNREAD_REPLY_TOP_GAP);
  };

  const showLoaded = (request: SearchRequest): (() => void) => {
    const messageId = request.target.messageId;
    const match = transcript.search.place(messageId, request.terms, request.place);
    const row = match ? transcript.rowOfTextPart(messageId, match.partId) : -1;
    const rowKey = row >= 0 ? transcript.rows()[row]?.key : undefined;
    if (!match || rowKey === undefined) {
      showMessageOf(request);
      request.onNotFound();
      return noop;
    }
    request.takeViewport();
    const view = input.view();
    const release = view?.holdMatch({ rowKey, messageId, offsetTop: UNREAD_REPLY_TOP_GAP }, () => transcript.search.measureMatch(match)) ?? noop;
    if (!view) transcript.scrollToRowAt(row, UNREAD_REPLY_TOP_GAP);
    const frame = requestAnimationFrame(() => {
      request.onShown({ key: `m:${messageId}`, part: match.partId, row, order: match.order });
    });
    return () => {
      cancelAnimationFrame(frame);
      release();
    };
  };

  return {
    showSearchMatch: (request) => {
      if (request.sessionId !== input.sessionId()) {
        request.onNotFound();
        return noop;
      }
      if (transcript.rowOfMessage(request.target.messageId) >= 0) return showLoaded(request);
      let canceled = false;
      let release: () => void = noop;
      const stopLoading = input.loadUntilMessage(request.target.messageId, {
        found: () => {
          if (!canceled) release = showLoaded(request);
        },
        missing: request.onNotFound,
        interrupted: request.onInterrupted,
      });
      return () => {
        canceled = true;
        stopLoading();
        release();
      };
    },
    paintSearchHighlights: transcript.search.paint,
  };
}
