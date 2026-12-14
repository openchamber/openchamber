import { View } from "nsh";

import { UiPageFrame, type RenderedPageAnswer } from "../../src/ui/ui-page-frame";
import { uiPageFramePart, uiPageFrameStates } from "../../src/ui/ui-page-frame.states";
import { probe } from "../probe";

const NEVER_SETTLES = "ui-page-frame-narrow";

const answerKind = (answer: RenderedPageAnswer) => ("declined" in answer ? "declined" : "notDrawn" in answer ? "not-drawn" : "summary");

function answerFor(id: string) {
  return (answer: RenderedPageAnswer): Promise<void> => {
    probe(`answer:${answer.callId}:${answerKind(answer)}`)();
    return id === NEVER_SETTLES ? new Promise<void>(() => {}) : Promise.resolve();
  };
}

const pageWaiting = (pageId: string) => probe(`waiting:${pageId}`)();

export function UiPageFrameFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {uiPageFrameStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <UiPageFrame
            testID={id}
            part={uiPageFramePart(id)}
            {...props}
            answerRenderedPage={answerFor(id)}
            dispatchPageWaiting={pageWaiting}
          />
        </View>
      ))}
    </View>
  );
}
