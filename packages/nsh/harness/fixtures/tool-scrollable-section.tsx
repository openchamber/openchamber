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
const REPORT_LIMIT_MS = 2000;
const WHEEL_LIMIT_MS = 15000;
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
  onScroll?: (offset: number) => void;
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
        onScroll={(event) => props.onScroll?.(event.offset.y)}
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
  let reported = 0;
  let waiting: { done: (offset: number) => boolean; resolve: () => void } | undefined;

  const report = (offset: number) => {
    reported = offset;
    if (waiting?.done(offset)) {
      waiting.resolve();
      waiting = undefined;
    }
  };

  const until = (done: (offset: number) => boolean, limitMs: number) =>
    new Promise<void>((resolve) => {
      if (done(reported)) {
        resolve();
        return;
      }
      const timer = setTimeout(() => {
        waiting = undefined;
        resolve();
      }, limitMs);
      waiting = {
        done,
        resolve: () => {
          clearTimeout(timer);
          resolve();
        },
      };
    });

  const reach = async (offset: number) => {
    await until((at) => Math.abs(at - offset) <= 0.5, REPORT_LIMIT_MS);
    await settle();
  };

  const awaitingWheel = signal(false);

  let landed: number | undefined;

  const wheel = async (index: number, deltaY: number) => {
    probe(`hold:${state.id}:step-${index + 1}:native-wheel`)();
    if (!host.params.nativeWheel) return;
    const before = reported;
    awaitingWheel.set(true);
    await until((at) => at <= before + deltaY + 0.5, WHEEL_LIMIT_MS);
    awaitingWheel.set(false);
    await settle();
    landed = reported;
  };

  const restoreAfterWheel = async () => {
    if (landed === undefined || Math.abs(reported - landed) > 0.5) return;
    scroll?.scrollTo({ y: state.final.scrollTop, animated: false });
    await reach(state.final.scrollTop);
  };

  const play = async () => {
    await settle();
    if (state.scrollTop !== undefined) {
      scroll?.scrollTo({ y: state.scrollTop, animated: false });
      await reach(state.scrollTop);
    }
    for (const [index, step] of (state.steps ?? []).entries()) {
      if (step.do === "output") {
        output.set({ rows: step.rows, streaming: step.streaming });
        await reach(landed ?? step.expect.scrollTop);
      } else if (step.do === "scroll") {
        if (step.to === "end") scroll?.scrollToEnd({ animated: false });
        else scroll?.scrollTo({ y: step.to, animated: false });
        await reach(step.expect.scrollTop);
      } else {
        await wheel(index, step.deltaY);
      }
      probe(`step:${state.id}:${index + 1}`)();
    }
    await restoreAfterWheel();
    props.onDone();
  };

  effect(() => {
    untracked(() => void play());
  });

  return (
    <View>
      {awaitingWheel() ? <View accessibilityLabel={`${state.id}-awaiting-wheel`} class="absolute h-px w-px" /> : null}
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
        onScroll={report}
      />
    </View>
  );
}

function ScriptedMatrix() {
  let done = 0;
  const allDone = signal(false);
  const finished = () => {
    done += 1;
    if (done !== toolScrollableStates.length) return;
    probe("tss:done")();
    allDone.set(true);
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
      {allDone() ? <View accessibilityLabel="tss-done" class="absolute h-px w-px" /> : null}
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
