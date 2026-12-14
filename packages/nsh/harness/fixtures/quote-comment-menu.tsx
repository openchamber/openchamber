import { host, View } from "nsh";

import { QuoteCommentMenu } from "../../src/ui/quote-comment-menu";
import {
  QUOTE_FIXTURE_GAP,
  QUOTE_FIXTURE_PADDING,
  QUOTE_FRAME_HEIGHT,
  quoteCommentMenuStates,
  quoteFrameAnchor,
  quoteMenuTestID,
} from "../../src/ui/quote-comment-menu.states";
import { probe } from "../probe";

const fixtureTarget = { directory: "/workspace/openchamber", sessionKey: "ses_fixture" };

export function QuoteCommentMenuFixture() {
  const only = host.params.only;
  const shown = quoteCommentMenuStates.filter((state) => !only || state.id === only);
  return (
    <View
      testID="fixture"
      class="self-start items-start bg-background text-foreground"
      style={{ padding: QUOTE_FIXTURE_PADDING, gap: QUOTE_FIXTURE_GAP }}
    >
      {shown.map((state, index) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, height: QUOTE_FRAME_HEIGHT, direction: state.direction }}>
          <View testID={state.id} class="flex-1">
            <QuoteCommentMenu
              testID={quoteMenuTestID(state.id)}
              anchor={quoteFrameAnchor(state, index)}
              quote={state.quote}
              fileLabel={state.fileLabel}
              onOpen={probe(`${state.id}:open`)}
              onClose={probe(`${state.id}:close`)}
              onDirtyChange={(dirty) => probe(`${state.id}:dirty:${dirty}`)()}
              draftTarget={state.target ? fixtureTarget : undefined}
              addDraft={
                state.target
                  ? (target, draft) => {
                    probe(`${state.id}:addDraft:${JSON.stringify({ target, draft })}`)();
                    return state.target === "added" ? "draft-1" : null;
                  }
                  : undefined
              }
              focusChatInput={probe(`${state.id}:focusChatInput`)}
            />
          </View>
        </View>
      ))}
    </View>
  );
}
