import { attachReceivedPageToComposer } from "../composer/received-page-context";
import { reloadReceivedPages, useReceivedPagesStore } from "@/components/chat/sharePages/received/receivedPagesStore";
import { useReceivedPage } from "@/components/chat/sharePages/received/useReceivedPage";
import { hasWaitingAnswers, useWaitingAnswersStore } from "@/components/chat/sharePages/waitingAnswersStore";
import { useSharedPagesFeeds } from "@/hooks/useSharedPagesFeeds";
import { openReceivedPage, refreshReceivedPage } from "@/lib/received-pages/api";
import { openSession } from "@/lib/router/openSessionFromRoute";
import { isSharingTurnedOff } from "@/lib/share-pages/api";

import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { ReceivedPagePanel } from "../../ui/received-page-panel";
import { ReceivedPagesTab } from "../../ui/received-pages-tab";
import type { ReceivedPagesSurfaceProps, SurfaceProps } from "./types";
import { openReceivedPageTab, renameReceivedPageTab } from "./received-tabs";

const pinPrompt = { openReceivedPage, isSharingTurnedOff };

function ReceivedPageSurface(props: SurfaceProps & { receivedId: string }) {
  const state = useHook(() => useReceivedPage(props.receivedId));
  return (
    <ReceivedPagePanel
      testID={props.testID}
      receivedId={props.receivedId}
      receivedPage={state()}
      refreshReceivedPage={refreshReceivedPage}
      setReceivedPageTabTitle={(id: string, title: string | null) => renameReceivedPageTab(props.directory, id, title)}
      addReceivedPageToChat={attachReceivedPageToComposer}
      pinPrompt={pinPrompt}
    />
  );
}

function ReceivedPagesListSurface(props: SurfaceProps) {
  useHook(() => useSharedPagesFeeds());
  const received = select(useReceivedPagesStore, (state) => state);
  const waitingShown = select(useWaitingAnswersStore, hasWaitingAnswers);
  const waitingPages = select(useWaitingAnswersStore, (state) => state.pages);
  return (
    <ReceivedPagesTab
      testID={props.testID}
      pages={received().pages}
      openReceivedPage={(id: string, title: string) => openReceivedPageTab(props.directory, id, title)}
      openSession={(sessionId: string) => openSession(sessionId)}
      listProps={{
        get waitingShown() { return waitingShown(); },
        get waitingPages() { return waitingPages(); },
        get receivedPages() { return received().pages; },
        get receivedPagesError() { return received().error; },
        get receivedPagesTurnedOff() { return received().turnedOff; },
        reloadReceivedPages,
      }}
    />
  );
}

export function ReceivedPagesSurface(props: ReceivedPagesSurfaceProps) {
  return () => {
    const receivedId = props.receivedId;
    return receivedId
      ? <ReceivedPageSurface testID={props.testID} directory={props.directory} receivedId={receivedId} />
      : <ReceivedPagesListSurface testID={props.testID} directory={props.directory} />;
  };
}
