import { host, platform, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { WorkflowAnswerBlock } from "../../src/ui/workflow-answer-block";
import { WORKFLOW_ANSWER_LOCALE, workflowAnswerBlockColumns } from "../../src/ui/workflow-answer-block.states";
import { probe } from "../probe";

export function WorkflowAnswerBlockFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(WORKFLOW_ANSWER_LOCALE);
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-8 bg-background px-4 pb-4 pt-14 text-base leading-6 text-foreground antialiased">
      {locale() === WORKFLOW_ANSWER_LOCALE && workflowAnswerBlockColumns.map((column) => (
        <View class="items-start gap-3">
          {column.map(({ id, width, direction, answer, raw }) => {
            const showRaw = probe(`${id}:raw`);
            const showFormatted = probe(`${id}:formatted`);
            return (
              <View testID={`${id}-frame`} style={{ width, direction }}>
                <WorkflowAnswerBlock
                  testID={id}
                  answer={answer}
                  defaultRaw={raw}
                  onRawChange={(next) => (next ? showRaw : showFormatted)()}
                />
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}
