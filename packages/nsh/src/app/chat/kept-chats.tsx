import { cleanup, effect, platform, untracked, View } from "nsh";
import type { Accessor, JSX } from "nsh";

import type { createMessageContexts } from "../../chat/message-contexts";
import type { TranscriptView } from "../../chat/Transcript";
import { phoneSurface } from "../../host/phone-surface";
import { memo } from "../../state/bind";
import { keptTranscript, whileShown, type ShownTranscript } from "../../stores/kept-transcript";
import { KEPT_CHATS } from "../../stores/row-snapshot";
import type { TranscriptStore } from "../../stores/transcript";
import type { resolvePromptSession } from "./chat-data";
import { chatLeftOnScreen, waitBeforeSkeleton } from "./chat-left-on-screen";

type ContextsOf = ReturnType<typeof createMessageContexts>;
type Place = { view: TranscriptView | null; atEnd: boolean; scrolled: boolean; topTurn: string | null };

const NATIVE = "native";
const NO_CONTEXTS: ReturnType<ContextsOf> = [];

export type RowScope = {
  sessionId: () => string | null;
  directory: () => string | null;
  promptSession: () => ReturnType<typeof resolvePromptSession>;
  promptReadOnly: () => boolean;
  pins: () => ReadonlySet<string>;
  selecting: () => boolean;
};

export type KeptChat = {
  store: ShownTranscript;
  scope: RowScope;
  shown: Accessor<boolean>;
  contextsOf: ContextsOf;
  onView: (view: TranscriptView | null) => void;
  onAtEndChange: (atEnd: boolean) => void;
  onScrolledChange: (scrolled: boolean) => void;
  onTopTurn: (turnId: string | null) => void;
};

export function createKeptChats(input: RowScope & {
  transcript: TranscriptStore;
  contextsOf: ContextsOf;
  view: () => TranscriptView | null;
  findingPlace: Accessor<boolean>;
  failed: () => boolean;
  showView: (view: TranscriptView | null) => void;
  showAtEnd: (atEnd: boolean) => void;
  showScrolled: (scrolled: boolean) => void;
  showTopTurn: (turnId: string | null) => void;
  leaveView: () => void;
  draw: (chat: KeptChat) => JSX.Element;
}) {
  const { transcript } = input;
  const places = new Map<string, Place>();
  let recent: string[] = [];

  const owners = memo(() => {
    if (platform.os !== "web") return [NATIVE];
    const sessionId = transcript.session()?.id;
    if (sessionId) recent = [...recent.filter((id) => id !== sessionId), sessionId].slice(phoneSurface() ? -1 : -KEPT_CHATS);
    return [...recent].sort();
  }, (one, other) => one.join() === other.join());

  const hasRows = () => transcript.rows().length > 0;
  const waiting = platform.os === "web" && !phoneSurface()
    ? waitBeforeSkeleton({ sessionId: input.sessionId, pending: () => !hasRows() && !input.failed() })
    : () => false;
  const covering = chatLeftOnScreen({
    session: () => transcript.session()?.id ?? null,
    findingPlace: input.findingPlace,
    mayCover: () => waiting() || (hasRows() && !input.failed()),
  });
  const holdsSkeleton = memo(() => {
    if (!waiting()) return false;
    if (transcript.session()?.id !== input.sessionId()) return hasRows() && !input.findingPlace();
    const left = covering();
    return left !== null && owners().includes(left);
  });

  const mount = (owner: Accessor<string>) => {
    const id = untracked(owner);
    const kept = id !== NATIVE;
    const shown = memo(() => !kept || transcript.session()?.id === id);
    const current = memo(() => shown() && (!kept || input.sessionId() === id));
    const placing = memo(() => shown() && input.findingPlace());
    const covers = memo(() => !shown() && covering() === id);
    const place: Place = { view: null, atEnd: true, scrolled: false, topTurn: null };
    places.set(id, place);
    cleanup(() => {
      if (places.get(id) === place) places.delete(id);
      if (input.view() === place.view) input.leaveView();
    });
    if (kept) effect(() => {
      if (!shown()) return;
      untracked(() => {
        input.showView(place.view);
        input.showAtEnd(place.atEnd);
        input.showScrolled(place.scrolled);
        input.showTopTurn(place.topTurn);
      });
    });
    const contexts = new Map<string, ReturnType<ContextsOf>>();
    const whenShown = (show: () => void) => { if (untracked(shown)) show(); };
    const chat = input.draw({
      store: kept ? keptTranscript(transcript, id) : transcript,
      shown,
      scope: {
        sessionId: () => (kept ? id : input.sessionId()),
        directory: whileShown(current, input.directory),
        promptSession: whileShown(current, input.promptSession),
        promptReadOnly: whileShown(current, input.promptReadOnly),
        pins: whileShown(current, input.pins),
        selecting: memo(() => shown() && input.selecting()),
      },
      contextsOf: (messageId) => {
        if (!current()) return contexts.get(messageId) ?? NO_CONTEXTS;
        const own = input.contextsOf(messageId);
        contexts.set(messageId, own);
        return own;
      },
      onView: (view) => { place.view = view; whenShown(() => input.showView(view)); },
      onAtEndChange: (atEnd) => { place.atEnd = atEnd; whenShown(() => input.showAtEnd(atEnd)); },
      onScrolledChange: (scrolled) => { place.scrolled = scrolled; whenShown(() => input.showScrolled(scrolled)); },
      onTopTurn: (turnId) => { place.topTurn = turnId; whenShown(() => input.showTopTurn(turnId)); },
    });
    return (
      <View class={`${!kept ? "min-h-0 flex-1" : shown() ? "absolute inset-0" : covers() ? "pointer-events-none absolute inset-0" : "invisible pointer-events-none absolute inset-0"} ${placing() ? "pointer-events-none opacity-0" : ""}`} accessibilityElementsHidden={!shown()}>
        {chat}
      </View>
    );
  };

  return { owners, mount, holdsSkeleton, placeOf: (sessionId: string) => places.get(sessionId) };
}
