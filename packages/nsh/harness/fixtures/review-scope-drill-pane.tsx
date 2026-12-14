import { Text, View } from "nsh";

import { ReviewScopeDrillPane } from "../../src/ui/review-scope-drill-pane";
import { REVIEW_SCOPE_TEXT, reviewScopeDrillPaneStates } from "../../src/ui/review-scope-drill-pane.states";

const block = (id: string, text: string) => (
  <View testID={id} class="flex-1 p-2">
    <Text class="text-[13.5px] leading-[20px]">{text}</Text>
  </View>
);

export function ReviewScopeDrillPaneFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {reviewScopeDrillPaneStates.map((state) => (
        <View testID={`${state.id}-frame`} class="flex-col" style={{ width: state.width, height: state.height, direction: state.direction }}>
          <View testID={state.id} class="min-h-0 flex-1 flex-col">
          <ReviewScopeDrillPane
            isWide={state.isWide}
            drilled={state.drilled}
            list={block(`${state.id}-list`, REVIEW_SCOPE_TEXT.list)}
            header={state.header ? <View testID={`${state.id}-header`} class="h-8 px-2"><Text class="text-[13.5px] leading-[20px]">{REVIEW_SCOPE_TEXT.header}</Text></View> : null}
            emptyOrError={state.emptyOrError ? block(`${state.id}-error`, REVIEW_SCOPE_TEXT.error) : null}
            selectPrompt={block(`${state.id}-prompt`, REVIEW_SCOPE_TEXT.prompt)}
            renderFileTree={() => block(`${state.id}-tree`, REVIEW_SCOPE_TEXT.tree)}
            renderSelectedFile={() => block(`${state.id}-file`, REVIEW_SCOPE_TEXT.file)}
            renderAccordion={() => block(`${state.id}-accordion`, REVIEW_SCOPE_TEXT.accordion)}
          />
          </View>
        </View>
      ))}
    </View>
  );
}
