import { signal, Text, View } from "nsh";

import { PromptHistorySearchPanel } from "../../src/ui/prompt-history-search-panel";
import {
  PROMPT_HISTORY,
  PROMPT_HISTORY_FRAME,
  PROMPT_HISTORY_LIVE_ID,
  PROMPT_HISTORY_REPLACEMENT,
  promptHistorySearchPanelStates,
} from "../../src/ui/prompt-history-search-panel.states";
import type { PromptHistorySearchPanelState } from "../../src/ui/prompt-history-search-panel.states";
import { probe } from "../probe";

function Frame(props: { state: PromptHistorySearchPanelState; olderRequest?: number }) {
  const { id, direction, initialQuery, anchorClearance } = props.state;
  return (
    <View
      testID={`${id}-frame`}
      class="relative flex-col justify-end"
      style={{ width: PROMPT_HISTORY_FRAME.width, height: anchorClearance ?? PROMPT_HISTORY_FRAME.height, direction }}
    >
      <PromptHistorySearchPanel
        testID={id}
        history={props.state.history}
        initialQuery={initialQuery}
        olderRequest={props.olderRequest ?? 0}
        anchorClearance={anchorClearance}
        onPick={(candidate) => probe(`${id}:pick:${candidate.value.text}`)()}
        onClose={(reason) => probe(`${id}:close:${reason}`)()}
      />
    </View>
  );
}

function Live() {
  const olderRequest = signal(0);
  const replaced = signal(false);
  const state = (): PromptHistorySearchPanelState => ({
    id: PROMPT_HISTORY_LIVE_ID,
    direction: "ltr",
    history: replaced() ? PROMPT_HISTORY_REPLACEMENT : PROMPT_HISTORY,
    initialQuery: "",
  });
  return (
    <View class="gap-2">
      <View class="flex-row gap-2">
        <View testID={`${PROMPT_HISTORY_LIVE_ID}-older`} role="button" focusable={false} onPress={() => olderRequest.set(olderRequest() + 1)}>
          <Text>older</Text>
        </View>
        <View testID={`${PROMPT_HISTORY_LIVE_ID}-replace`} role="button" focusable={false} onPress={() => replaced.set(true)}>
          <Text>replace</Text>
        </View>
      </View>
      <Frame state={state()} olderRequest={olderRequest()} />
    </View>
  );
}

export function PromptHistorySearchPanelFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {promptHistorySearchPanelStates.map((state) => <Frame state={state} />)}
      <Live />
    </View>
  );
}
