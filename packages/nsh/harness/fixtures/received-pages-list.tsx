import { batch, cleanup, host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { ReceivedPageRow, ReceivedPagesList } from "../../src/ui/received-pages-list";
import {
  receivedPageRowStates,
  receivedPagesFeeds,
  receivedPagesListStates,
  receivedPagesMessageStates,
  RECEIVED_PAGES_LOCALE,
  recoveredPage,
  refreshedPage,
} from "../../src/ui/received-pages-list.states";
import { probe } from "../probe";

type Frame = (typeof receivedPagesListStates)[number];
type OnOpen = Parameters<typeof ReceivedPageRow>[0]["onOpen"];

function openProbe(id: string): OnOpen {
  return (page, title) => probe(`${id}:open:${JSON.stringify({ page, title })}`)();
}

function ListFrame({ state }: { state: Frame }) {
  const { id, width, height, feed, captioned } = state;
  const initial = receivedPagesFeeds[feed];
  const pages = signal(initial.pages);
  const error = signal(initial.error);
  if (feed === "populated" && !captioned) {
    cleanup(host.on("received-pages-list:refresh", () => {
      pages.set(receivedPagesFeeds.populated.pages.map((page) => (
        page.receivedId === refreshedPage.receivedId ? refreshedPage : page
      )));
    }));
  }
  const reload = () => {
    probe(`${id}:retry`)();
    batch(() => {
      pages.set([recoveredPage]);
      error.set(null);
    });
  };
  return (
    <View testID={`${id}-frame`} style={{ width, height }}>
      <ReceivedPagesList
        turnedOff={initial.turnedOff}
        pages={pages()}
        error={error()}
        captioned={captioned}
        onOpen={openProbe(id)}
        reloadReceivedPages={reload}
        testID={id}
      />
    </View>
  );
}

export function ReceivedPagesListFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const ready = signal(false);
  void showLocale(RECEIVED_PAGES_LOCALE).then(ready.set);
  return () => ready() ? (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      <View class="items-start gap-2">
        {receivedPagesMessageStates.map((state) => <ListFrame state={state} />)}
      </View>
      <View class="items-start gap-2">
        {receivedPagesListStates.map((state) => <ListFrame state={state} />)}
      </View>
      <View class="items-start gap-2">
        {receivedPageRowStates.map(({ id, width, direction, page }) => (
          <View testID={`${id}-frame`} style={{ width, direction }}>
            <ReceivedPageRow testID={id} page={page} onOpen={openProbe(id)} />
          </View>
        ))}
      </View>
    </View>
  ) : null;
}
