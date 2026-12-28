import { cleanup, effect, inputModality, keymap, Scroll, signal, Text, View } from "nsh";
import type { GestureResponderEvent } from "nsh";

import type { JsonNode, WorkflowAnswer } from "@/lib/workflows/model";

import { t } from "../lib/i18n";
import { SimpleMarkdownRenderer } from "./markdown-renderer";
import { TooltipContent } from "./tooltip";

export type WorkflowAnswerBlockProps = {
  answer: WorkflowAnswer;
  defaultRaw?: boolean;
  onRawChange?: (raw: boolean) => void;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const WRAP = "select-text whitespace-pre-wrap break-words";

function partID(id: string | undefined, part: string): string | undefined {
  return id === undefined ? undefined : `${id}-${part}`;
}

function isRecord(node: JsonNode): node is Extract<JsonNode, { kind: "record" }> {
  return node.kind === "record";
}

function JsonTree(props: { node: JsonNode; testID?: string }) {
  return () => {
    const { node, testID } = props;
    if (node.kind === "scalar") {
      return (
        <Text class={`${WRAP} ${node.tone === "string" ? "text-foreground" : "font-mono text-muted-foreground"}`} style={{ writingDirection: "auto" }}>
          {node.text}
        </Text>
      );
    }
    if (node.kind === "record") {
      return (
        <View class="gap-1.5">
          {node.entries.map(([key, value], index) => {
            const inline = value.kind === "scalar" && value.text.length <= 60 && !value.text.includes("\n");
            const id = partID(testID, `field-${index}`);
            return (
              <View testID={id} class={`min-w-0 ${inline ? "flex-row items-baseline gap-2" : "gap-0.5"}`}>
                <Text testID={partID(id, "term")} class={`shrink-0 select-text text-start text-muted-foreground ${MICRO}`} style={{ direction: "ltr", writingDirection: "ltr" }}>
                  {key}
                </Text>
                <View class={`min-w-0 ${inline ? "shrink" : ""} ${META}`}>
                  <JsonTree node={value} testID={id} />
                </View>
              </View>
            );
          })}
        </View>
      );
    }
    if (node.items.length === 0) {
      return <Text class="select-text font-mono text-muted-foreground">[]</Text>;
    }
    if (node.items.every(isRecord)) {
      return (
        <View class="gap-1.5">
          {node.items.map((item, index) => {
            const id = partID(testID, `item-${index}`);
            return (
              <View testID={id} class="rounded-[9px] bg-tile-inset px-3 py-2">
                <JsonTree node={item} testID={id} />
              </View>
            );
          })}
        </View>
      );
    }
    return (
      <View role="list" class="gap-0.5 ps-4">
        {node.items.map((item, index) => {
          const id = partID(testID, `item-${index}`);
          return (
            <View testID={id} class={`relative ${META}`}>
              <View class="absolute start-[-0.75rem] top-[0.4375rem] size-[0.25rem] rounded-full bg-foreground" />
              <JsonTree node={item} testID={id} />
            </View>
          );
        })}
      </View>
    );
  };
}

function RawAnswer(props: { value: Extract<WorkflowAnswer, { kind: "json" }>["value"]; testID?: string }) {
  const width = signal<number>();
  return (
    <Scroll
      testID={props.testID}
      horizontal
      class="self-stretch"
      style={{ direction: "ltr" }}
      onLayout={({ bounds }) => width.set(bounds.size.width)}
    >
      <Text class={`${WRAP} ${META} font-mono text-foreground`} style={{ width: width(), writingDirection: "ltr" }}>
        {JSON.stringify(props.value, null, 2)}
      </Text>
    </Scroll>
  );
}

function FormatToggle(props: { raw: boolean; onToggle: () => void; testID?: string }) {
  const tooltip = signal<"hover" | "focus" | "touch" | null>(null);
  const label = () => t(props.raw ? "workflows.panel.answer.formatted" : "workflows.panel.answer.raw");
  const description = () => t(props.raw
    ? "contextTooltips.workspace.workflow.answerFormatted"
    : "contextTooltips.workspace.workflow.answerRaw");
  let start: GestureResponderEvent | undefined;
  let hold: ReturnType<typeof setTimeout> | undefined;
  let dismiss: ReturnType<typeof setTimeout> | undefined;
  let suppressPress = false;

  const cancelHold = () => {
    clearTimeout(hold);
    start = undefined;
  };
  const close = () => {
    clearTimeout(dismiss);
    tooltip.set(null);
    suppressPress = false;
  };
  const endTouch = () => {
    cancelHold();
    if (tooltip() === "touch") dismiss = setTimeout(close, 1600);
  };
  cleanup(() => {
    clearTimeout(hold);
    clearTimeout(dismiss);
  });
  effect(() => {
    if (tooltip() !== null) return keymap.bind("escape", close, { when: "always", overFocused: true });
  });

  return (
    <View
      testID={partID(props.testID, "toggle")}
      role="button"
      accessibilityLabel={label()}
      accessibilityState={{ pressed: props.raw }}
      accessibilityDescription={tooltip() !== null ? description() : undefined}
      class={`${MICRO} max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9 justify-center self-end text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover`}
      onPress={() => {
        if (suppressPress) {
          suppressPress = false;
          return;
        }
        close();
        props.onToggle();
      }}
      onFocus={() => {
        if (inputModality() !== "pointer") tooltip.set("focus");
      }}
      onBlur={() => {
        if (tooltip() === "focus") close();
      }}
      onTouchStart={(event) => {
        if (event.pointerType === "mouse") return;
        cancelHold();
        close();
        start = event;
        hold = setTimeout(() => {
          suppressPress = true;
          tooltip.set("touch");
        }, 600);
      }}
      onTouchMove={(event) => {
        if (start?.identifier === event.identifier &&
            (Math.abs(event.pageX - start.pageX) > 10 || Math.abs(event.pageY - start.pageY) > 10)) cancelHold();
      }}
      onTouchEnd={endTouch}
      onTouchCancel={endTouch}
      tooltip={
        <TooltipContent
          testID={partID(props.testID, "tooltip")}
          sideOffset={6}
          open={tooltip() !== null}
          onOpenChange={(open) => {
            if (tooltip() === "touch" || tooltip() === "focus") return;
            if (!open) tooltip.set(null);
            else if (tooltip() === null) tooltip.set("hover");
          }}
        >
          <Text>{description()}</Text>
        </TooltipContent>
      }
    >
      <Text>{label()}</Text>
    </View>
  );
}

export function WorkflowAnswerBlock(props: WorkflowAnswerBlockProps) {
  const raw = signal(props.defaultRaw ?? false);
  return () => {
    const { answer, testID } = props;
    if (answer.kind === "text") {
      return (
        <SimpleMarkdownRenderer
          content={answer.text}
          singleTilde={false}
          className="typography-markdown-body"
          enableFileReferences={false}
        />
      );
    }
    return (
      <View testID={testID} class="gap-2">
        <FormatToggle
          testID={testID}
          raw={raw()}
          onToggle={() => {
            const next = !raw();
            raw.set(next);
            props.onRawChange?.(next);
          }}
        />
        {raw()
          ? <RawAnswer value={answer.value} testID={partID(testID, "raw")} />
          : <View testID={partID(testID, "tree")}><JsonTree node={answer.tree} testID={testID} /></View>}
      </View>
    );
  };
}
