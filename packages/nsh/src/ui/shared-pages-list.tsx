import { View } from "nsh";

import type { ReceivedPageItem } from "@/lib/received-pages/api";
import type { WaitingPage } from "@/lib/share-pages/api";

import { ReceivedPagesList } from "./received-pages-list";
import { WaitingAnswersSection } from "./waiting-answers-list";

export type SharedPagesListProps = {
  onOpenReceived: (page: ReceivedPageItem, title: string) => void;
  onOpenSession: (sessionId: string) => void;
  waitingShown?: boolean;
  waitingPages?: WaitingPage[] | null;
  receivedPages?: ReceivedPageItem[] | null;
  receivedPagesError?: string | null;
  receivedPagesTurnedOff?: boolean;
  reloadReceivedPages?: () => void;
  testID?: string;
};

export function SharedPagesList(props: SharedPagesListProps) {
  const received = (captioned: boolean) => (
    <ReceivedPagesList
      testID={captioned && props.testID ? `${props.testID}-received` : props.testID}
      captioned={captioned}
      pages={props.receivedPages}
      error={props.receivedPagesError}
      turnedOff={props.receivedPagesTurnedOff}
      reloadReceivedPages={props.reloadReceivedPages}
      onOpen={props.onOpenReceived}
    />
  );

  return () => props.waitingShown ? (
    <View testID={props.testID} class="flex flex-col">
      <WaitingAnswersSection
        testID={props.testID ? `${props.testID}-waiting` : undefined}
        pages={props.waitingPages}
        onOpenSession={props.onOpenSession}
      />
      {received(true)}
    </View>
  ) : received(false);
}
