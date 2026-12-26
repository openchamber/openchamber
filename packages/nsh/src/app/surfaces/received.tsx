import { colorScheme, computed, untracked } from "nsh";
import { useContext } from "react";

import { reloadReceivedPages, useReceivedPagesStore } from "@/components/chat/sharePages/received/receivedPagesStore";
import { useReceivedPage } from "@/components/chat/sharePages/received/useReceivedPage";
import { hasWaitingAnswers, useWaitingAnswersStore } from "@/components/chat/sharePages/waitingAnswersStore";
import { ThemeSystemContext } from "@/contexts/theme-system-context";
import { useSharedPagesFeeds } from "@/hooks/useSharedPagesFeeds";
import { answerReceivedPage, fetchReceivedPageDocument, openReceivedPage, refreshReceivedPage } from "@/lib/received-pages/api";
import { openSession } from "@/lib/router/openSessionFromRoute";
import { isSharingTurnedOff } from "@/lib/share-pages/api";

import { t } from "../../lib/i18n";
import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { ReceivedPagePanel } from "../../ui/received-page-panel";
import { ReceivedPagesTab } from "../../ui/received-pages-tab";
import { attachReceivedPageToComposer } from "../composer/received-page-context";
import type { ReceivedPagesSurfaceProps, SurfaceProps } from "./types";
import { receivedPageShell, receivedPageShellHtml } from "./received-page-shell";
import { openReceivedPageTab, renameReceivedPageTab } from "./received-tabs";

const pinPrompt = { openReceivedPage, isSharingTurnedOff };

export function ReceivedPageSurface(props: SurfaceProps & { receivedId: string; onAddedToChat?: () => void }) {
  const state = useHook(() => useReceivedPage(props.receivedId));
  const theme = useHook(() => useContext(ThemeSystemContext));
  const refusal = untracked(() => t("chat.sharedPage.panel.sendFailed"));
  const token = crypto.randomUUID();
  const shellHtml = computed(() => receivedPageShellHtml((theme()?.currentTheme.metadata.variant ?? colorScheme()) === "dark" ? "dark" : "light", refusal, token));
  return (
    <ReceivedPagePanel
      testID={props.testID}
      receivedId={props.receivedId}
      receivedPage={state()}
      refreshReceivedPage={refreshReceivedPage}
      fetchReceivedPageDocument={fetchReceivedPageDocument}
      frameShell={(html, answer) => receivedPageShell(shellHtml(), token, html, answer)}
      answerReceivedPage={answerReceivedPage}
      setReceivedPageTabTitle={(id: string, title: string | null) => renameReceivedPageTab(props.directory, id, title)}
      onAddedToChat={props.onAddedToChat}
      addReceivedPageToChat={attachReceivedPageToComposer}
      pinPrompt={pinPrompt}
    />
  );
}

export function sharedPagesListProps() {
  useHook(() => useSharedPagesFeeds());
  const received = select(useReceivedPagesStore, (state) => state);
  const waitingShown = select(useWaitingAnswersStore, hasWaitingAnswers);
  const waitingPages = select(useWaitingAnswersStore, (state) => state.pages);
  return {
    get waitingShown() { return waitingShown(); },
    get waitingPages() { return waitingPages(); },
    get receivedPages() { return received().pages; },
    get receivedPagesError() { return received().error; },
    get receivedPagesTurnedOff() { return received().turnedOff; },
    reloadReceivedPages,
  };
}

function ReceivedPagesListSurface(props: SurfaceProps) {
  const list = sharedPagesListProps();
  return (
    <ReceivedPagesTab
      testID={props.testID}
      pages={list.receivedPages}
      openReceivedPage={(id: string, title: string) => openReceivedPageTab(props.directory, id, title)}
      openSession={(sessionId: string) => openSession(sessionId)}
      listProps={list}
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
