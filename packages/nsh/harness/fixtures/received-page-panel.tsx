import { signal, View } from "nsh";

import type { ReceivedPage } from "@/lib/received-pages/api";

import { ReceivedPagePanel } from "../../src/ui/received-page-panel";
import type { ReceivedPageState } from "../../src/ui/received-page-panel";
import { receivedPagePanelStates } from "../../src/ui/received-page-panel.states";
import type { ReceivedPagePanelState } from "../../src/ui/received-page-panel.states";
import { probe } from "../probe";

function pageStateOf(state: ReceivedPagePanelState): ReceivedPageState {
  const page = signal<ReceivedPage | null>(state.load === "ready" ? state.page : null);
  return {
    get page() {
      return page();
    },
    error: state.load === "failed" || state.load === "missing" ? "Could not read the shared page" : null,
    missing: state.load === "missing",
    turnedOff: false,
    reload: async () => probe(`${state.id}:reload`)(),
    accept: (next) => page.set(next),
    fail: probe(`${state.id}:fail`),
  };
}

export function ReceivedPagePanelFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {receivedPagePanelStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, height: state.height, direction: state.direction }}>
          <ReceivedPagePanel
            testID={state.id}
            receivedId={state.receivedId}
            canAddToChat={state.canAddToChat}
            receivedPage={pageStateOf(state)}
            fetchReceivedPageDocument={async () => state.html}
            addReceivedPageToChat={() => probe(`${state.id}:addToChat`)()}
            onAddedToChat={probe(`${state.id}:onAddedToChat`)}
          />
        </View>
      ))}
    </View>
  );
}
