import { effect, host, platform, signal, Text, untracked, View } from "nsh";
import type { ScrollRef } from "nsh";

import { Button } from "../../src/ui/button";
import { ToolScrollableSection } from "../../src/ui/tool-scrollable-section";
import {
  TOOL_SCROLLABLE_CELL_WIDTH,
  TOOL_SCROLLABLE_ROW_HEIGHT,
  TOOL_SCROLLABLE_WIDE_TEXT,
  toolScrollableFollowStates,
  toolScrollableRowText,
  toolScrollableSizeStates,
  toolScrollableStates,
} from "../../src/ui/tool-scrollable-section.states";
import type { ToolScrollableMaxHeight, ToolScrollableState } from "../../src/ui/tool-scrollable-section.states";
import { probe } from "../probe";

type Output = { rows: number; streaming: boolean };

const STEP_SETTLE_MS = 50;
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, STEP_SETTLE_MS));

function Rows(props: { id: string; rows: number; wideRow?: boolean }) {
  return (
    <>
      {Array.from({ length: props.rows }, (_, row) => (
        <View testID={`${props.id}-row-${row}`} class="flex-row items-center px-2" style={{ height: TOOL_SCROLLABLE_ROW_HEIGHT }}>
          <Text class="self-start whitespace-nowrap text-[12.5px] leading-[18px] text-muted-foreground">
            {props.wideRow && row === 0 ? TOOL_SCROLLABLE_WIDE_TEXT : toolScrollableRowText(row)}
          </Text>
        </View>
      ))}
    </>
  );
}

function Section(props: {
  id: string;
  maxHeight: ToolScrollableMaxHeight;
  rows: number;
  streaming: boolean;
  wideRow?: boolean;
  disableHorizontal?: boolean;
  onScrollRef?: (ref: ScrollRef) => void;
}) {
  return (
    <View testID={`${props.id}-frame`} style={{ width: TOOL_SCROLLABLE_CELL_WIDTH }}>
      <ToolScrollableSection
        testID={props.id}
        ref={props.onScrollRef}
        maxHeightClass={props.maxHeight}
        disableHorizontal={props.disableHorizontal}
        followKey={props.streaming ? `${props.id}:${props.rows}` : undefined}
        onScrollShadowChange={(shadow) => probe(`shadow:${props.id}:${shadow}`)()}
      >
        <Rows id={props.id} rows={props.rows} wideRow={props.wideRow} />
      </ToolScrollableSection>
    </View>
  );
}

function ScriptedCell(props: { state: ToolScrollableState; onDone: () => void }) {
  const { state } = props;
  const output = signal<Output>({ rows: state.rows, streaming: state.streaming === true });
  let scroll: ScrollRef | undefined;

  const play = async () => {
    await settle();
    if (state.scrollTop !== undefined) {
      scroll?.scrollTo({ y: state.scrollTop, animated: false });
      await settle();
    }
    for (const [index, step] of (state.steps ?? []).entries()) {
      if (step.do === "output") {
        output.set({ rows: step.rows, streaming: step.streaming });
      } else if (step.do === "scroll") {
        if (step.to === "end") scroll?.scrollToEnd({ animated: false });
        else scroll?.scrollTo({ y: step.to, animated: false });
      } else {
        probe(`hold:${state.id}:step-${index + 1}:native-wheel`)();
      }
      await settle();
      probe(`step:${state.id}:${index + 1}`)();
    }
    props.onDone();
  };

  effect(() => {
    untracked(() => void play());
  });

  return (
    <Section
      id={state.id}
      maxHeight={state.maxHeight}
      rows={output().rows}
      streaming={output().streaming}
      wideRow={state.wideRow}
      disableHorizontal={state.disableHorizontal}
      onScrollRef={(ref) => {
        scroll = ref;
      }}
    />
  );
}

function ScriptedMatrix() {
  let done = 0;
  const finished = () => {
    done += 1;
    if (done === toolScrollableStates.length) probe("tss:done")();
  };
  const row = (states: readonly ToolScrollableState[]) => (
    <View class="flex-row items-start gap-4">
      {states.map((state) => (
        <ScriptedCell state={state} onDone={finished} />
      ))}
    </View>
  );
  return (
    <View testID="fixture" class="self-start gap-4 bg-background p-4 text-foreground">
      {row(toolScrollableSizeStates)}
      {row(toolScrollableFollowStates)}
    </View>
  );
}

const LIVE_ROWS = [8, 16, 20, 25, 30, 40] as const;

function LiveSection() {
  const output = signal<Output>({ rows: 8, streaming: true });
  const update = (next: Partial<Output>) => output.set({ ...output(), ...next });
  return (
    <View testID="fixture" class="self-start gap-4 bg-background p-4 text-foreground">
      <View class="flex-row flex-wrap gap-2">
        {LIVE_ROWS.map((count) => (
          <Button testID={`live-rows-${count}`} label={`${count} rows`} onPress={() => update({ rows: count })} />
        ))}
        <Button testID="live-complete" label="Complete" onPress={() => update({ streaming: false })} />
        <Button testID="live-complete-40" label="40 rows, complete" onPress={() => update({ rows: 40, streaming: false })} />
        <Button testID="live-stream" label="Stream" onPress={() => update({ streaming: true })} />
      </View>
      <Section id="tss-live" maxHeight="max-h-60" rows={output().rows} streaming={output().streaming} />
    </View>
  );
}

export function ToolScrollableSectionFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  return host.params.live ? <LiveSection /> : <ScriptedMatrix />;
}
