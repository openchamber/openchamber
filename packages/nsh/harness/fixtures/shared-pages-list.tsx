import { signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { PauseClock } from "../../src/ui/pause-clock";
import { SharedPagesList } from "../../src/ui/shared-pages-list";
import { receivedPage, sharedPagesListStates } from "../../src/ui/shared-pages-list.states";
import { probe } from "../probe";

type State = (typeof sharedPagesListStates)[number][number];

function SharedPagesListFrame({ state }: { state: State }) {
  const { id, width, direction, waitingPages, waitingTurnedOff, receivedError, receivedTurnedOff } = state;
  const received = signal(state.receivedPages);

  return (
    <View testID={`${id}-frame`} style={{ width, direction: direction ?? "ltr" }}>
      <SharedPagesList
        testID={id}
        waitingShown={!waitingTurnedOff && Boolean(waitingPages?.length)}
        waitingPages={waitingPages}
        receivedPages={received()}
        receivedPagesError={received() === null ? receivedError : null}
        receivedPagesTurnedOff={receivedTurnedOff}
        onOpenReceived={(page, title) => probe(`${id}:received:${JSON.stringify(page)}:${title}`)()}
        onOpenSession={(sessionId) => probe(`${id}:session:${sessionId}`)()}
        reloadReceivedPages={() => {
          probe(`${id}:retry`)();
          received.set([receivedPage]);
        }}
      />
    </View>
  );
}

export function SharedPagesListFixture() {
  void showLocale("fr");
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      {locale() === "fr" ? (
        <PauseClock paused>
          {sharedPagesListStates.map((column) => (
            <View class="items-start gap-3">
              {column.map((state) => <SharedPagesListFrame state={state} />)}
            </View>
          ))}
        </PauseClock>
      ) : null}
    </View>
  );
}
