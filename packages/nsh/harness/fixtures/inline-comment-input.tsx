import { host, platform, View } from "nsh";

import { InlineCommentInput } from "../../src/ui/inline-comment-input";
import { inlineCommentInputStates, SUGGESTION_CODE } from "../../src/ui/inline-comment-input.states";
import { probe } from "../probe";

export function InlineCommentInputFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const rejectSave = host.params.rejectSave === "true";
  return (
    <View testID="fixture" class="self-start items-start gap-4 bg-background p-4 text-foreground">
      {inlineCommentInputStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <InlineCommentInput
            testID={state.id}
            initialText={state.initialText}
            fileLabel={state.fileLabel}
            lineRange={state.lineRange}
            wholeFile={state.wholeFile}
            floating={state.floating}
            band={state.band}
            saveLabel={state.saveLabel}
            saving={state.saving}
            review={state.review
              ? {
                add: (text, range) => {
                  probe(`${state.id}:review.add:${text}:${range ? `${range.start}-${range.end}` : ""}`)();
                  return state.review === "pending" ? new Promise<boolean>(() => {}) : Promise.resolve(true);
                },
                suggestionCode: state.review === "suggest" ? () => SUGGESTION_CODE : undefined,
              }
              : undefined}
            onTextChange={(text) => probe(`${state.id}:onTextChange:${text.length}`)()}
            onSave={(text, range) => {
              probe(`${state.id}:onSave:${text}:${range ? `${range.start}-${range.end}${range.side ? `:${range.side}` : ""}` : ""}`)();
              return rejectSave ? false : undefined;
            }}
            onCancel={probe(`${state.id}:onCancel`)}
            attachCitedImages={() => probe(`${state.id}:attachCitedImages`)()}
          />
        </View>
      ))}
    </View>
  );
}
