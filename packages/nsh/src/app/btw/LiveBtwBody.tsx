import { computed, effect, signal, Text, untracked, View, windowSize } from "nsh";
import type { JSX } from "nsh";
import { Data } from "openchamber-native";

import type { LastMessageState } from "@/components/chat/sessionErrorNoticeState";

import { t } from "../../lib/i18n";
import { unreadHistory } from "../../sources/native-signals";
import { Transcript, type TranscriptView } from "../../chat/Transcript";
import type { TranscriptStore } from "../../stores/transcript";
import { chatColumnPadding } from "../../ui/chat-column-padding";
import { FormCard } from "../../ui/form-card";
import { Icon } from "../../ui/icon";
import { PauseClock } from "../../ui/pause-clock";
import { PermissionCard } from "../../ui/permission-card";
import { SessionErrorNotice } from "../../ui/session-error-notice";
import { fadeMask, scrollEdges, type ScrollEdges, type ScrollGeometry } from "../../ui/scroll-shadow";
import { Spinner } from "../../ui/spinner";
import { createBtwRequests, type BtwRequestCards } from "./btw-requests";
import { createSideSearch } from "./side-search";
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
export function LiveBtwBody(props: { sessionId: string; directory: string; boundaryMessageID: string | null; working: boolean; testID?: string }) {
  const holds = claimSideSession(props.sessionId);
  return () => holds() ? untracked(() => <SideMessages {...props} />) : null;
}

export function SideMessages(props: { sessionId: string; directory: string; boundaryMessageID: string | null; working: boolean; fill?: boolean; filePanelDirectory?: () => string; bar?: (busy: () => boolean) => JSX.Element; search?: boolean; testID?: string }) {
  const store = createSideTranscript(props.sessionId, props.boundaryMessageID, !props.fill);
  const search = props.search ? createSideSearch(store, props.sessionId, props.directory, props.testID) : null;
  const requests = createBtwRequests(props.sessionId, props.directory);
  const body = () => (
    <>
      <BtwMessages
        testID={props.testID}
        store={store}
        requests={requests}
        sessionId={props.sessionId}
        directory={props.directory}
        working={props.working}
        fill={props.fill}
        filePanelDirectory={props.filePanelDirectory}
        historyRead={() => !unreadHistory().side}
        refetch={async () => Data.followSide(props.sessionId)}
        onView={search?.onView}
        onUserScroll={search?.onUserScroll}
        history={search?.history}
        overlay={search?.bar}
      />
      {props.bar?.(store.running)}
    </>
  );
  return search ? (
    <View class="min-h-0 flex-1 flex-col" focusable={false} {...search.surface}>
      {untracked(body)}
    </View>
  ) : body();
}

/**
 * React's BtwMessages: the fork's rows in a `Transcript`, at most `min(55vh, 520px)` tall and as
 * tall as its content below that, with React's list footer (the form and permission cards, the
 * error notice, the working row) as the list's own footer, so it scrolls with the rows and a tall
 * form's actions stay reachable. Until a row arrives it shows React's loading line. With `fill` it
 * takes its host's height instead: a session's chat tab in the context panel.
 */
export function BtwMessages(props: {
  store: TranscriptStore;
  requests: BtwRequestCards;
  sessionId: string;
  directory: string;
  working: boolean;
  refetch: () => Promise<void>;
  fill?: boolean;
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
  const blocked = () => requests.permissions().length > 0 || requests.forms().length > 0;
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
    <View testID={part("footer")} class={props.fill ? undefined : "px-3 pt-2"}>
      {blocked() ? (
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
      <View
        testID={part("working")}
        accessibilityElementsHidden={!working()}
        class={`flex-row items-center gap-2 px-1 py-2 text-muted-foreground ${working() ? "" : "opacity-0"}`}
      >
        <PauseClock paused={!working()}><Spinner class="size-3.5" /></PauseClock>
        <Text class="text-xs">{t("chat.btw.working")}</Text>
      </View>
    </View>
  );

  // Each branch is made untracked: the transcript reads its store as it is made, and those reads
  // must not make this branch again (only `empty` switches it).
  return () => empty() ? untracked(() => (
    <View testID={part("loading")} class={`flex-row items-center gap-2 px-4 py-4 text-muted-foreground ${props.fill ? "flex-1 justify-center" : ""}`}>
      <Icon name="loader-4" class="size-4 animate-spin" />
      {props.fill ? null : <Text class="text-sm">{t("chat.btw.loading")}</Text>}
    </View>
  )) : untracked(() => (
    <View testID={part("body")} onLayout={({ bounds }) => width.set(bounds.size.width - SCROLLBAR_STRIP - BODY_PADDING * 2)} class={`relative w-full flex-col overflow-hidden ${props.fill ? "min-h-0 flex-1" : "pr-[6px]"}`} style={props.fill ? undefined : { height: height(), maskImage: fadeMask(edges(), FADE, "vertical", height()) }}>
      <Transcript
        store={store}
        testID={part("transcript")}
        topInset={props.fill ? undefined : EDGE_PADDING}
        tailReserve={props.fill ? 0 : EDGE_PADDING}
        gutterPx={() => (props.fill ? 0 : BODY_PADDING) + columnPadding()}
        peek={!props.fill}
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
