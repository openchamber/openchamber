import { signal, Text, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { BlockBody, BlockLine, BlockLineToggleContext } from "../../src/ui/block-line";
import { blockLineStates } from "../../src/ui/block-line.states";
import type { BlockLineState } from "../../src/ui/block-line.states";
import { probe } from "../probe";

const META = "text-[12.5px] leading-[18px] text-start";

function stripIDs(id: string) {
  return { stripTestID: `${id}-strip`, strokeTestID: `${id}-stroke` };
}

function CallbackCase({ state }: { state: Exclude<BlockLineState, { kind: "details" }> }) {
  const visible = signal(true);
  const onToggle = () => {
    probe(`${state.id}:toggle`)();
    visible.set(false);
  };
  const isLine = state.kind === "line";

  return (
    <View
      testID={`${state.id}-frame`}
      class={isLine ? "relative mx-2 h-6" : "relative"}
      style={{ width: state.width, direction: state.direction }}
      focusable={false}
      onPress={probe(`${state.id}:parent`)}
    >
      <If when={visible()}>
        {state.kind === "line" ? (
          <BlockLine
            {...stripIDs(state.id)}
            topOffset={state.topOffset}
            bottomOffset={state.bottomOffset}
            onToggle={state.toggle ? onToggle : undefined}
          />
        ) : (
          <BlockBody
            {...stripIDs(state.id)}
            testID={`${state.id}-body`}
            onToggle={onToggle}
            style={{ opacity: state.opacity }}
          >
            {state.text === "" ? null : (
              <Text testID={`${state.id}-text`} class={META} style={{ writingDirection: state.direction }}>
                {state.labelKey ? t(state.labelKey) : state.text}
              </Text>
            )}
          </BlockBody>
        )}
      </If>
    </View>
  );
}

function DetailsCase({ state }: { state: Extract<BlockLineState, { kind: "details" }> }) {
  const open = signal(state.initiallyOpen);
  const toggle = () => {
    const next = !open();
    probe(`${state.id}:${next ? "open" : "close"}`)();
    open.set(next);
  };

  return (
    <BlockLineToggleContext.Provider value={toggle}>
      <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
        <View
          testID={`${state.id}-summary`}
          class="cursor-pointer py-1.5 focus-visible:bg-interactive-hover"
          role="button"
          accessibilityLabel={state.summary}
          accessibilityState={{ expanded: open() }}
          onPress={toggle}
        >
          <Text testID={`${state.id}-label`} class={META}>{state.summary}</Text>
        </View>
        <If when={open()}>
          <View testID={`${state.id}-panel`} class="relative ms-2 ps-3 pb-1">
            <BlockLine {...stripIDs(state.id)} bottomOffset={4} />
            <Text testID={`${state.id}-text`} class={META}>{state.text}</Text>
          </View>
        </If>
      </View>
    </BlockLineToggleContext.Provider>
  );
}

export function BlockLineFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {blockLineStates.map((state) => state.kind === "details"
        ? <DetailsCase state={state} />
        : <CallbackCase state={state} />)}
    </View>
  );
}
