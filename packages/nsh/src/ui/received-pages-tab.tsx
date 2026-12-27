import { Scroll } from "nsh";

import type { ReceivedPageItem } from "@/lib/received-pages/api";
import { getRuntimeKey } from "@/lib/runtime-switch";

import { useListScrollMemory } from "../ported/hooks/useListScrollMemory";
import { useHook } from "../state/hooks/use-hook";
import { liveProps } from "./live-props";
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
  const memory = useHook(() => useListScrollMemory(`received-pages:${getRuntimeKey()}`, { ready: props.pages != null }));
  return (
    <Scroll
      browserScrollbar
      testID={props.testID}
      ref={(node) => memory().ref(node)}
      onScroll={(event) => memory().onScroll(event)}
      class="h-full min-h-0"
      contentClass="min-h-full"
    >
      <SharedPagesList
        {...liveProps(() => props.listProps ?? {})}
        onOpenReceived={(page: ReceivedPageItem, title: string) => props.openReceivedPage?.(page.receivedId, title)}
        onOpenSession={(sessionId: string) => { void props.openSession?.(sessionId); }}
      />
    </Scroll>
  );
}
