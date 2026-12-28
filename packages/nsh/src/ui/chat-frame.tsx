import { effect, signal, untracked, View } from "nsh";
import type { JSX, Point, ViewRef } from "nsh";

import { RAISED_SHADOW, WorkspacePanelEdge } from "./elevation";
import { expectChatGrowth } from "./motion/chat-width";
import { ThemeBackdrop } from "./theme-backdrop";
import { scaled } from "./root-size";

const START_GAP = 8;

export type ChatFrameProps = {
  flushStart: boolean;
  bottomGap: boolean;
  covered: boolean;
  class?: string;
  children: JSX.Element;
  testID?: string;
};

export function ChatFrame(props: ChatFrameProps) {
  const origin = signal<Point>({ x: 0, y: 0 });
  let frame: ViewRef | undefined;
  const startGap = () => props.flushStart ? 0 : scaled(START_GAP);
  let shownGap = untracked(startGap);
  effect(() => {
    const growth = shownGap - startGap();
    shownGap = startGap();
    untracked(() => expectChatGrowth(growth));
  });
  const place = async () => {
    const box = await frame?.measure();
    if (!box) return;
    const { x, y } = untracked(origin);
    if (box.pagePosition.x !== x || box.pagePosition.y !== y) origin.set(box.pagePosition);
  };
  return (
    <View
      testID={props.testID}
      ref={(ref) => { frame = ref; }}
      class={`relative min-h-0 min-w-0 flex-1 overflow-hidden rounded-[12px] bg-background ${RAISED_SHADOW} ${props.class ?? ""}`}
      style={{ marginStart: startGap(), marginBottom: props.bottomGap ? scaled(8) : 0 }}
      onLayout={() => void place()}
    >
      {props.covered ? null : <ThemeBackdrop origin={origin()} />}
      {props.children}
      <WorkspacePanelEdge />
    </View>
  );
}
