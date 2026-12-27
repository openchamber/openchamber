import { cleanup, computed, effect, signal, Text, untracked, View, windowSize } from "nsh";
import type { JSX, ViewRef } from "nsh";
import { Data, Transcript as NativeTranscript } from "openchamber-native";

import type { LastMessageState } from "@/components/chat/sessionErrorNoticeState";
import { useRecoverableQuestionsStore } from "@/sync/recoverable-questions";

import { t } from "../../lib/i18n";
import { unreadHistory } from "../../sources/native-signals";
import { Transcript, type TranscriptView } from "../../chat/Transcript";
import { select } from "../../state/bind";
import type { TranscriptStore } from "../../stores/transcript";
import { chatColumnPadding } from "../../ui/chat-column-padding";
import { FormCard } from "../../ui/form-card";
import { Icon } from "../../ui/icon";
import { PauseClock } from "../../ui/pause-clock";
import { PermissionCard } from "../../ui/permission-card";
import { SessionErrorNotice } from "../../ui/session-error-notice";
import { fadeMask, scrollEdges, type ScrollEdges, type ScrollGeometry } from "../../ui/scroll-shadow";
import { Spinner } from "../../ui/spinner";
import { formsHoldTurn } from "../chat/assistant-status";
import { createBtwRequests, type BtwRequestCards } from "./btw-requests";
import { claimSideSession, createSideTranscript } from "./side-session";

const BODY_MAX = 520;
const BODY_SHARE_OF_WINDOW = 0.55;
const BODY_PADDING = 12;
const SCROLLBAR_STRIP = 6;
const EDGE_PADDING = 4;
const FADE = 32;

/**
 * The expanded btw panel's body on the live fork: the data layer follows the fork beside the open
 * session (`Data.followSide`), its rows past the boundary fill a transcript store of their own, and
 * its permission requests and forms come from `createBtwRequests`.
 */
export function LiveBtwBody(props: { sessionId: string; directory: string; boundaryMessageID: string | null; working: boolean; onTurnHeld?: (held: boolean) => void; testID?: string }) {
  const holds = claimSideSession(false, props.sessionId);
  return () => holds() ? untracked(() => <SideMessages {...props} />) : null;
}

export function SideMessages(props: { sessionId: string; directory: string; boundaryMessageID: string | null; working: boolean; onTurnHeld?: (held: boolean) => void; testID?: string }) {
  const store = createSideTranscript(false, props.sessionId, props.boundaryMessageID, true);
  const requests = createBtwRequests(props.sessionId, props.directory);
  const releasedForms = select(useRecoverableQuestionsStore, (state) => state.releasedForms);
  const turnHeld = computed(() => {
    if (requests.permissions().length > 0) return true;
    const forms = requests.forms().map(({ props: { form } }) => form);
    if (forms.length === 0) return false;
    store.rows();
    return formsHoldTurn(forms, NativeTranscript.sideMessages(false), props.sessionId, releasedForms());
  });
  effect(() => props.onTurnHeld?.(turnHeld()));
  cleanup(() => props.onTurnHeld?.(false));
  return (
    <BtwMessages
      testID={props.testID}
      store={store}
      requests={requests}
      sessionId={props.sessionId}
      directory={props.directory}
      working={props.working}
      historyRead={() => !unreadHistory().btw}
      refetch={async () => Data.followSide(false, props.sessionId)}
    />
  );
}

/**
 * React's BtwMessages: the fork's rows in a `Transcript`, at most `min(55vh, 520px)` tall and as
 * tall as its content below that, with React's list footer (the form and permission cards, the
 * error notice, the working row) as the list's own footer, so it scrolls with the rows and a tall
 * form's actions stay reachable. Until a row arrives it shows React's loading line. With `column` it
 * takes its host's height instead, under a composer that floats over its end and shows the requests
 * and the working state: a session's chat tab in the context panel.
 */
export function BtwMessages(props: {
  store: TranscriptStore;
  requests: BtwRequestCards;
  sessionId: string;
  directory: string;
  working: boolean;
  refetch: () => Promise<void>;
  column?: {
    tailReserve: () => number;
    floor: () => ViewRef | null;
    waiting: () => boolean;
    onAtEndChange: (atEnd: boolean) => void;
  };
  filePanelDirectory?: () => string;
  historyRead?: () => boolean;
  onView?: (view: TranscriptView | null) => void;
  onUserScroll?: () => void;
  history?: Parameters<typeof Transcript>[0]["history"];
  overlay?: () => JSX.Element;
  testID?: string;
}) {
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);
  const store = props.store;
  const requests = props.requests;
  const contentHeight = signal<number | null>(null);
  const edges = signal<ScrollEdges>({ before: false, after: false }, { equals: (a, b) => a.before === b.before && a.after === b.after });
  const scrolled = (geometry: ScrollGeometry) => {
    contentHeight.set(geometry.content);
    edges.set(geometry.content <= maxHeight() ? { before: false, after: false } : scrollEdges(geometry, 0));
  };
  const width = signal(0);
  const columnPadding = () => chatColumnPadding(width());
  const maxHeight = () => Math.min(BODY_MAX, Math.round(windowSize().height * BODY_SHARE_OF_WINDOW));
  const height = () => {
    const content = contentHeight();
    return content === null ? maxHeight() : Math.min(maxHeight(), content);
  };
  const column = props.column;
  const blocked = () => column ? column.waiting() : requests.permissions().length > 0 || requests.forms().length > 0;
  // React's sessionIsWorking: never while the fork waits on a permission or a form.
  const working = () => !blocked() && (props.working || store.running());
  effect(() => store.holdWork(blocked()));
  // React's readLastMessageState on the fork's newest prompt or answer, for its SessionErrorNotice.
  const lastMessage = computed((): LastMessageState => {
    store.rows();
    const last = store.lastConversationMessage();
    if (!last) return null;
    if (last.role === "assistant") {
      const completed = last.completed ?? 0;
      return { role: "assistant", timestamp: completed > 0 ? completed : last.created, hasError: last.error != null };
    }
    return { role: "user", timestamp: last.created, hasError: false };
  });
  const empty = computed(() => store.rows().length === 0);

  const footer = () => (
    <View testID={part("footer")} class={column ? undefined : "px-3 pt-2"}>
      {blocked() && !column ? (
        <View testID={part("requests")} style={{ paddingHorizontal: columnPadding() }}>
          <Each of={requests.forms()} key={(entry) => entry.key}>{(entry) => <FormCard {...entry().props} testID={part(`form-${entry().key}`)} />}</Each>
          <Each of={requests.permissions()} key={(entry) => entry.key}>
            {(entry) => <PermissionCard {...entry().props} testID={part(`permission-${entry().key}`)} />}
          </Each>
        </View>
      ) : null}
      <SessionErrorNotice
        testID={part("error")}
        sessionId={props.sessionId}
        directory={props.directory}
        status={working() ? { type: "busy" } : { type: "idle" }}
        statusSnapshotReady
        lastMessage={lastMessage()}
        refetchSessionMessages={props.refetch}
      />
      {column ? null : <View
        testID={part("working")}
        accessibilityElementsHidden={!working()}
        class={`flex-row items-center gap-2 px-1 py-2 text-muted-foreground ${working() ? "" : "opacity-0"}`}
      >
        <PauseClock paused={!working()}><Spinner class="size-3.5" /></PauseClock>
        <Text class="text-xs">{t("chat.btw.working")}</Text>
      </View>}
    </View>
  );

  // Each branch is made untracked: the transcript reads its store as it is made, and those reads
  // must not make this branch again (only `empty` switches it).
  return () => empty() ? untracked(() => (
    <View testID={part("loading")} class={`flex-row items-center gap-2 px-4 py-4 text-muted-foreground ${column ? "flex-1 justify-center" : ""}`}>
      <Icon name="loader-4" class="size-4 animate-spin" />
      {column ? null : <Text class="text-sm">{t("chat.btw.loading")}</Text>}
    </View>
  )) : untracked(() => (
    <View testID={part("body")} onLayout={({ bounds }) => width.set(bounds.size.width - SCROLLBAR_STRIP - BODY_PADDING * 2)} class={`relative w-full flex-col overflow-hidden ${column ? "min-h-0 flex-1" : "pr-[6px]"}`} style={column ? undefined : { height: height(), maskImage: fadeMask(edges(), FADE, "vertical", height()) }}>
      <Transcript
        store={store}
        testID={part("transcript")}
        topInset={column ? undefined : EDGE_PADDING}
        tailReserve={column ? column.tailReserve() : EDGE_PADDING}
        floor={column?.floor}
        onAtEndChange={column?.onAtEndChange}
        gutterPx={() => (column ? 0 : BODY_PADDING) + columnPadding()}
        peek={!column}
        rowClass=""
        footer={footer}
        pinEnd
        filePanelDirectory={props.filePanelDirectory}
        historyRead={props.historyRead}
        sessionDirectory={() => props.directory}
        onScrollGeometry={scrolled}
        onView={props.onView}
        onUserScroll={props.onUserScroll}
        history={props.history}
      />
      {props.overlay?.()}
    </View>
  ));
}
