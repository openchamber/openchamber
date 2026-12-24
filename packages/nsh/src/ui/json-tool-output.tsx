import { Text, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select, snapshot } from "../state/bind";
import { Button } from "./button";
import { cx } from "./class-names";
import { CopyToolOutputButton } from "./copy-tool-output-button";
import { HighlightedCode } from "./highlighted-code";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { JsonSummaryView } from "./json-summary-view";
import { JsonTreeViewer } from "./json-tree/json-tree-viewer";
import { tryParseJsonOutput, unwrapTextBlocks } from "./tool-renderers";
import { Tooltip } from "./tooltip";

type JsonOutputResult = ReturnType<typeof tryParseJsonOutput>;
type JsonViewMode = "summary" | "formatted" | "raw";
type ViewButton = { mode: JsonViewMode; icon: IconName; labelKey: "chat.toolPart.showNavigableJson" | "chat.toolPart.showFormattedJson" | "chat.toolPart.showRawJson" };

const VIEW_BUTTONS: readonly ViewButton[] = [
  { mode: "summary", icon: "list-unordered", labelKey: "chat.toolPart.showNavigableJson" },
  { mode: "formatted", icon: "node-tree", labelKey: "chat.toolPart.showFormattedJson" },
  { mode: "raw", icon: "code-box", labelKey: "chat.toolPart.showRawJson" },
];

const CODE_CLASS = "pe-12 font-mono text-[12px] leading-[18px] text-muted-foreground";
const TREE_MAX_HEIGHT = 400;

export type JsonToolOutputProps = {
  jsonResult: JsonOutputResult;
  renderedOutput: string;
  testID?: string;
};

export function JsonToolOutput(props: JsonToolOutputProps) {
  const mode = select(useUIStore, (state) => state.toolJsonViewMode);
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  const body = () => {
    if (mode() === "formatted") {
      return (
        <View testID={part("tree")} style={{ maxHeight: TREE_MAX_HEIGHT }}>
          <JsonTreeViewer testID={part("tree")} data={props.jsonResult.data} class="min-h-0 shrink" fitContent initiallyExpandedDepth={1} />
        </View>
      );
    }
    if (mode() === "summary") {
      const text = unwrapTextBlocks(props.jsonResult.data);
      if (text === null) return <JsonSummaryView data={props.jsonResult.data} />;
      const normalized = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
      return (
        <View testID={part("code")} selectable class="pe-12">
          {normalized ? (
            <Text class="whitespace-pre-wrap break-words font-mono text-[12px] leading-[22px] text-syntax-foreground">
              {normalized}
            </Text>
          ) : null}
        </View>
      );
    }
    return (
      <View testID={part("code")} class={CODE_CLASS}>
        <HighlightedCode language="json" code={props.renderedOutput} wrap />
      </View>
    );
  };

  return (
    <View testID={props.testID} class="relative w-full min-w-0">
      <View class="absolute inset-e-0 top-0 z-10 flex-row items-center gap-1">
        {VIEW_BUTTONS.map((button) => (
          <Tooltip content={<Text>{t(button.labelKey)}</Text>}>
            <Button
              testID={part(button.mode)}
              variant="ghost"
              size="icon"
              accessibilityLabel={t(button.labelKey)}
              class={cx(
                "size-6 rounded-md text-muted-foreground hover:text-foreground",
                mode() === button.mode && "bg-interactive-selection text-interactive-selection-foreground",
              )}
              onPress={() => snapshot(useUIStore).setToolJsonViewMode(button.mode)}
            >
              <Icon name={button.icon} class="size-3.5" />
            </Button>
          </Tooltip>
        ))}
        <CopyToolOutputButton output={props.renderedOutput} />
      </View>
      {body()}
    </View>
  );
}
