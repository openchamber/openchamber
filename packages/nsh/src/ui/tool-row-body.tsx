import { computed, Text, View } from "nsh";

import type { ToolContentCompletion } from "@/hooks/useToolContentCompletion";

import { t } from "../lib/i18n";
import { META_TEXT } from "./tool-row-text";
import { BlockBody } from "./block-line";
import { ToolExpandedContent } from "./tool-expanded-content";
import { QuietAction } from "./tool-result-parts";

export type ToolRowBodyProps = Parameters<typeof ToolExpandedContent>[0] & {
  completion: ToolContentCompletion;
  onToggle: () => void;
  bodyTestID?: string;
};

const META = `${META_TEXT} text-muted-foreground`;

export function ToolRowBody(props: ToolRowBodyProps) {
  const status = computed(() => props.completion.status);
  const content = () => {
    if (status() === "whole") return <ToolExpandedContent {...props} />;
    if (status() === "loading") {
      const completion = props.completion;
      return completion.status === "loading" && completion.showProgress ? (
        <Text testID={props.bodyTestID && `${props.bodyTestID}-progress`} class={`${META} text-start`}>
          {t("chat.toolPart.content.loading")}
        </Text>
      ) : null;
    }
    return (
      <View class="flex-row items-center gap-2">
        <Text class={`${META} min-w-0 shrink text-start`}>{t("chat.toolPart.content.loadFailed")}</Text>
        <QuietAction
          testID={props.bodyTestID && `${props.bodyTestID}-retry`}
          label={t("chat.toolPart.content.retry")}
          onClick={() => {
            const current = props.completion;
            if (current.status === "failed") current.retry();
          }}
        />
      </View>
    );
  };

  return (
    <BlockBody
      testID={props.bodyTestID}
      stripTestID={props.bodyTestID && `${props.bodyTestID}-strip`}
      strokeTestID={props.bodyTestID && `${props.bodyTestID}-stroke`}
      onToggle={() => props.onToggle()}
    >
      {content()}
    </BlockBody>
  );
}
