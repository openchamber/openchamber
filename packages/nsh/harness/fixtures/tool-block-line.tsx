import { Canvas, host, signal, Text, token, View } from "nsh";
import { Collapsible } from "nsh/base";

import { BlockBody, BlockLine, BlockLineToggleContext } from "../../src/ui/tool-block-line";
import { toolBlockLineFixtureLayout, toolBlockLineStates } from "../../src/ui/tool-block-line.states";
import type { ToolBlockLineState } from "../../src/ui/tool-block-line.states";
import { probe } from "../probe";

const META = "text-[12.5px] leading-[18px] text-start";

function CallbackCase(props: {
  state: Exclude<ToolBlockLineState, { kind: "details" }>;
  changed: boolean;
  interactive: boolean;
}) {
  const { state } = props;
  const onToggle = probe(`${state.id}:toggle`);
  const onUpdatedToggle = probe(`${state.id}:updated`);
  const lineIDs = { stripTestID: `${state.id}-strip`, strokeTestID: `${state.id}-stroke` };

  return (
    <View
      testID={`${state.id}-frame`}
      class="relative"
      style={{ direction: state.direction, height: state.kind === "line" ? toolBlockLineFixtureLayout.lineFrameHeight : undefined }}
      onPress={props.interactive ? probe(`${state.id}:parent`) : undefined}
      focusable={false}
    >
      {state.kind === "line" ? (
        <BlockLine
          {...lineIDs}
          topOffset={props.changed ? 3 : state.topOffset}
          bottomOffset={props.changed ? 5 : state.bottomOffset}
          onToggle={props.changed ? onUpdatedToggle : onToggle}
        />
      ) : (
        <BlockBody
          {...lineIDs}
          testID={`${state.id}-body`}
          style={{ opacity: props.changed ? 0.5 : 1 }}
          onToggle={props.changed ? onUpdatedToggle : onToggle}
        >
          <Text testID={`${state.id}-text`} class={META} style={{ writingDirection: state.direction }}>
            {state.text}
          </Text>
        </BlockBody>
      )}
    </View>
  );
}

function DisclosureMarker(props: { open: boolean }) {
  return (
    <Canvas
      accessibilityElementsHidden
      class="pointer-events-none h-[18px] w-[13.25px] shrink-0"
      draw={(cx) => {
        cx.fillStyle = token("foreground");
        cx.beginPath();
        if (props.open) {
          cx.moveTo(0, 5);
          cx.lineTo(8.5, 5);
          cx.lineTo(4.25, 12.5);
        } else {
          cx.moveTo(0, 4.5);
          cx.lineTo(7.5, 8.75);
          cx.lineTo(0, 13);
        }
        cx.closePath();
        cx.fill();
      }}
    />
  );
}

function DetailsCase(props: { state: Extract<ToolBlockLineState, { kind: "details" }> }) {
  const { state } = props;
  const open = signal(state.initiallyOpen);
  const toggle = () => {
    const next = !open();
    open.set(next);
    probe(`${state.id}:${next ? "open" : "close"}`)();
  };
  return (
    <BlockLineToggleContext.Provider value={toggle}>
      <Collapsible
        testID={`${state.id}-frame`}
        style={{ direction: state.direction }}
        open={open()}
        content={
          <View testID={`${state.id}-panel`} class="relative ms-1 ps-3 pb-1">
            <BlockLine
              stripTestID={`${state.id}-strip`}
              strokeTestID={`${state.id}-stroke`}
              bottomOffset={toolBlockLineFixtureLayout.detailsBottomOffset}
            />
            <Text class={META} testID={`${state.id}-text`}>{state.text}</Text>
          </View>
        }
      >
        <View
          testID={`${state.id}-summary`}
          class="flex-row items-start cursor-pointer py-1.5"
          role="button"
          accessibilityLabel={state.summary}
          accessibilityState={{ expanded: open() }}
          onPress={toggle}
        >
          <DisclosureMarker open={open()} />
          <Text class={META} testID={`${state.id}-label`}>{state.summary}</Text>
        </View>
      </Collapsible>
    </BlockLineToggleContext.Provider>
  );
}

export function ToolBlockLineFixture() {
  const { width, padding, gap } = toolBlockLineFixtureLayout;
  const interactive = host.params.interactive === "1";
  const changed = signal(false);
  if (interactive) host.on("tool-block-line:update", () => changed.set(true));
  const states = toolBlockLineStates.filter((state) => !host.params.case || state.id === host.params.case);
  return (
    <BlockLineToggleContext.Provider value={interactive ? probe("outer-disclosure") : null}>
      <View testID="fixture" class="bg-background text-foreground antialiased" style={{ width, padding, gap }}>
        {states.map((state) => state.kind === "details"
          ? <DetailsCase state={state} />
          : <CallbackCase state={state} changed={changed()} interactive={interactive} />
        )}
      </View>
    </BlockLineToggleContext.Provider>
  );
}
