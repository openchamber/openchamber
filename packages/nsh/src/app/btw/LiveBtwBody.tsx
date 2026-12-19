import { cleanup, computed, signal, Text, untracked, View, windowSize } from "nsh";
import { Data } from "openchamber-native";

import type { LastMessageState } from "@/components/chat/sessionErrorNoticeState";

import { t } from "../../lib/i18n";
import { Transcript } from "../../chat/Transcript";
import { createTranscriptStore, type TranscriptStore } from "../../stores/transcript";
import { FormCard } from "../../ui/form-card";
import { Icon } from "../../ui/icon";
import { PauseClock } from "../../ui/pause-clock";
import { PermissionCard } from "../../ui/permission-card";
import { SessionErrorNotice } from "../../ui/session-error-notice";
import { effect } from "nsh";
import { Spinner } from "../../ui/spinner";
import { createBtwRequests, type BtwRequestCards } from "./btw-requests";
import { btwTranscriptSource } from "./btw-state";

const sideRevision = await Data.sideForms();

const BODY_MAX = 520;
const BODY_SHARE_OF_WINDOW = 0.55;

/**
 * The expanded btw panel's body on the live fork: the data layer follows the fork beside the open
 * session (`Data.followSide`), its rows past the boundary fill a transcript store of their own, and
 * its permission requests and forms come from `createBtwRequests`.
 */
export function LiveBtwBody(props: { sessionId: string; directory: string; boundaryMessageID: string | null; working: boolean; testID?: string }) {
  Data.followSide(props.sessionId);
  const source = btwTranscriptSource(props.boundaryMessageID);
  const store = createTranscriptStore({
    ...source,
    open: () => {
      const opened = source.open();
      // The old fork may still be open until the queued follow command reaches the native store.
      if (opened.id !== props.sessionId) throw new Error("Waiting for the selected fork");
      return opened;
    },
  });
  // The native follow command can reach the data layer after the initial render.
  // Its revision changes once the side session is available to open.
  let opened = false;
  effect(() => {
    sideRevision();
    if (opened) return;
    untracked(() => {
      try {
        store.load();
        opened = true;
      } catch (error) {
        console.warn("[btw] the fork's transcript did not open", error);
      }
    });
  });
  cleanup(() => {
    store.dispose();
    Data.closeSide();
  });
  const requests = createBtwRequests(props.sessionId, props.directory);
  return (
    <BtwMessages
      testID={props.testID}
      store={store}
      requests={requests}
      sessionId={props.sessionId}
      directory={props.directory}
      working={props.working}
      refetch={async () => Data.followSide(props.sessionId)}
    />
  );
}

/**
 * React's BtwMessages: the fork's rows in a `Transcript`, at most `min(55vh, 520px)` tall and as
 * tall as its content below that, with React's list footer (the form and permission cards, the
 * error notice, the working row) as the list's own footer, so it scrolls with the rows and a tall
 * form's actions stay reachable. Until a row arrives it shows React's loading line.
 */
export function BtwMessages(props: {
  store: TranscriptStore;
  requests: BtwRequestCards;
  sessionId: string;
  directory: string;
  working: boolean;
  refetch: () => Promise<void>;
  testID?: string;
}) {
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);
  const store = props.store;
  const requests = props.requests;
  const contentHeight = signal<number | null>(null);
  const maxHeight = () => Math.min(BODY_MAX, Math.round(windowSize().height * BODY_SHARE_OF_WINDOW));
  const height = () => {
    const content = contentHeight();
    return content === null ? maxHeight() : Math.min(maxHeight(), content);
  };
  const blocked = () => requests.permissions().length > 0 || requests.forms().length > 0;
  // React's sessionIsWorking: never while the fork waits on a permission or a form.
  const working = () => !blocked() && (props.working || store.busy());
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
    <View testID={part("footer")}>
      {blocked() ? (
        <View testID={part("requests")}>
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
    <View testID={part("loading")} class="flex-row items-center gap-2 px-4 py-4 text-muted-foreground">
      <Icon name="loader-4" class="size-4 animate-spin" />
      <Text class="text-sm">{t("chat.btw.loading")}</Text>
    </View>
  )) : untracked(() => (
    <View testID={part("body")} class="relative w-full flex-col overflow-hidden px-3 py-1" style={{ height: height() }}>
      <Transcript
        store={store}
        testID={part("transcript")}
        topInset={0}
        tailReserve={0}
        gutter="px-0"
        rowClass=""
        footer={footer}
        pinEnd
        onContentHeight={contentHeight.set}
      />
    </View>
  ));
}
