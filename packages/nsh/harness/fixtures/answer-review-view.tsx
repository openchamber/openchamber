import { host, platform, signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { answerReviewViewColumns, answerReviewViewLocale } from "../../src/ui/answer-review-view.states";
import { AnswerReviewView } from "../../src/ui/answer-review-view";
import { probe } from "../probe";

type Frame = (typeof answerReviewViewColumns)[number]["frames"][number];

function ReviewCase(props: { frame: Frame; columnWidth: number }) {
  const { id, review, open: initialOpen, width, direction = "ltr" } = props.frame;
  const open = signal(initialOpen ?? false);
  return (
    <View testID={`${id}-frame`} style={{ width: width ?? props.columnWidth, direction }}>
      <AnswerReviewView
        review={review}
        testID={id}
        technicalDetailsOpen={open()}
        onTechnicalDetailsOpenChange={(next) => {
          open.set(next);
          probe(`${id}:${next ? "open" : "close"}`)();
        }}
      />
    </View>
  );
}

export function AnswerReviewViewFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(answerReviewViewLocale);
  return (
    <If when={locale() === answerReviewViewLocale}>
      <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-[13px] leading-5 text-foreground antialiased">
        {answerReviewViewColumns.map(({ width, frames }) => (
          <View class="items-start gap-3" style={{ width }}>
            {frames.map((frame) => <ReviewCase frame={frame} columnWidth={width} />)}
          </View>
        ))}
      </View>
    </If>
  );
}
