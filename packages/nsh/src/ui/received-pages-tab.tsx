import type { ReceivedPageItem } from "@/lib/received-pages/api";
import { getRuntimeKey } from "@/lib/runtime-switch";

import { ScrollableOverlay } from "./scrollable-overlay";
import { SharedPagesList } from "./shared-pages-list";

type SharedPagesListBindings = Omit<Parameters<typeof SharedPagesList>[0], "onOpenReceived" | "onOpenSession">;

export type ReceivedPagesTabProps = {
  pages?: readonly ReceivedPageItem[] | null;
  openReceivedPage?: (receivedId: string, title: string) => void;
  openSession?: (sessionId: string) => void | Promise<void>;
  listProps?: SharedPagesListBindings;
  testID?: string;
};

export function ReceivedPagesTab(props: ReceivedPagesTabProps) {
  return (
    <ScrollableOverlay
      testID={props.testID}
      frameTestID={props.testID ? `${props.testID}-frame` : undefined}
      outerClass="h-full min-h-0"
      contentClass="min-h-full"
      memoryKey={`received-pages:${getRuntimeKey()}`}
      memoryReady={props.pages != null}
    >
      <SharedPagesList
        {...props.listProps}
        onOpenReceived={(page: ReceivedPageItem, title: string) => props.openReceivedPage?.(page.receivedId, title)}
        onOpenSession={(sessionId: string) => { void props.openSession?.(sessionId); }}
      />
    </ScrollableOverlay>
  );
}
