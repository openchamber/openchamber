import { describe, expect, test } from "nsh/test";

import { useEdgeSwipe } from "../../../src/ported/apps/useEdgeSwipe";
import type { EdgeSwipeHandlers, GestureOwner } from "../../../src/ported/apps/useEdgeSwipe";
import { createElement } from "../../../src/state/hooks/react";
import { act, createHookRoot } from "../../../src/state/hooks/roots";

const WIDTH = 390;

async function mount() {
  const opened: string[] = [];
  let enabled: boolean | undefined;
  let owner: GestureOwner = "drawer";
  let handlers: EdgeSwipeHandlers | null = null;
  const root = createHookRoot(null, null);
  const Harness = () => {
    handlers = useEdgeSwipe({
      enabled,
      onLeftEdgeSwipe: () => opened.push("left"),
      onRightEdgeSwipe: () => opened.push("right"),
      gestureOwner: () => owner,
    });
    return null;
  };
  const render = (next?: boolean) => {
    enabled = next;
    return act(() => root.render(createElement(Harness, {})));
  };
  await render();
  const live = () => {
    if (!handlers) throw new Error("useEdgeSwipe has not rendered");
    return handlers;
  };
  live().onLayout({ bounds: { size: { width: WIDTH } } });
  const touch = (type: "start" | "end", x: number, y = 100) => {
    const point = { pageX: x, pageY: y };
    if (type === "start") live().onTouchStart({ touches: [point], changedTouches: [point] });
    else live().onTouchEnd({ touches: [], changedTouches: [point] });
  };
  const selection = (text: string, dragging = false) => live().onSelectionChange({ text, dragging });
  return {
    opened,
    render,
    touch,
    selection,
    cancel: () => live().onTouchCancel(),
    startWith: (points: readonly { pageX: number; pageY: number }[]) => live().onTouchStart({ touches: points, changedTouches: points }),
    own: (next: GestureOwner) => { owner = next; },
    unmount: () => act(() => root.unmount()),
  };
}

describe("edge swipe selection isolation", () => {
  test("disabling and reopening a drawer discards pending gestures and restores selection guards", async () => {
    const h = await mount();
    h.touch("start", 20);
    await h.render(false);
    h.touch("end", 140);
    h.touch("start", 20);
    h.touch("end", 140);
    expect(h.opened).toEqual([]);
    await h.render(true);
    h.touch("end", 140);
    h.touch("start", 20);
    h.selection("Selectable rendered message text");
    h.selection("");
    h.touch("end", 140);
    expect(h.opened).toEqual([]);
    h.touch("start", 20);
    h.touch("end", 140);
    expect(h.opened).toEqual(["left"]);
  });

  test("re-enabling without any touch while disabled still drops the gesture started before", async () => {
    const h = await mount();
    h.touch("start", 20);
    await h.render(false);
    await h.render(true);
    h.touch("end", 140);
    expect(h.opened).toEqual([]);
  });

  for (const side of ["left", "right"] as const) {
    const startX = side === "left" ? 20 : 370;
    const endX = side === "left" ? 140 : 250;
    const longEndX = side === "left" ? startX + 160 : startX - 160;

    test(`${side}: ordinary edge swipes still open the drawer`, async () => {
      const h = await mount();
      h.touch("start", startX);
      h.touch("end", endX);
      expect(h.opened).toEqual([side]);
    });

    test(`${side}: an existing selection blocks the entire gesture`, async () => {
      const h = await mount();
      h.selection("Selectable rendered message text");
      h.touch("start", startX);
      h.selection("");
      h.touch("end", endX);
      expect(h.opened).toEqual([]);
    });

    test(`${side}: selecting text during a swipe cancels it even if the selection clears`, async () => {
      const h = await mount();
      h.touch("start", startX);
      h.selection("Selectable rendered message text");
      h.selection("");
      h.touch("end", endX);
      expect(h.opened).toEqual([]);
      h.touch("start", startX);
      h.touch("end", endX);
      expect(h.opened).toEqual([side]);
    });

    test(`${side}: selection start cancels before any text is selected`, async () => {
      const h = await mount();
      h.touch("start", startX);
      h.selection("", true);
      h.touch("end", endX);
      expect(h.opened).toEqual([]);
    });

    test(`${side}: an empty selection report does not block swiping`, async () => {
      const h = await mount();
      h.touch("start", startX);
      h.selection("");
      h.touch("end", endX);
      expect(h.opened).toEqual([side]);
    });

    test(`${side}: cancellation abandons the gesture`, async () => {
      const h = await mount();
      h.touch("start", startX);
      h.cancel();
      h.touch("end", endX);
      expect(h.opened).toEqual([]);
    });

    test(`${side}: wide content owns the gesture until it reaches its end`, async () => {
      const h = await mount();
      h.own("content");
      h.touch("start", startX);
      h.touch("end", longEndX);
      expect(h.opened).toEqual([]);
    });

    test(`${side}: a normal swipe at the end of wide content does not open the drawer`, async () => {
      const h = await mount();
      h.own("content-end");
      h.touch("start", startX);
      h.touch("end", endX);
      expect(h.opened).toEqual([]);
    });

    test(`${side}: a diagonal swipe at the end of wide content stays with the content`, async () => {
      const h = await mount();
      h.own("content-end");
      h.touch("start", startX);
      h.touch("end", endX, 160);
      expect(h.opened).toEqual([]);
    });

    test(`${side}: at the end of wide content the strict angle bar decides`, async () => {
      const h = await mount();
      h.own("content-end");
      h.touch("start", startX);
      h.touch("end", longEndX, 170);
      expect(h.opened).toEqual([]);
      h.touch("start", startX);
      h.touch("end", longEndX, 160);
      expect(h.opened).toEqual([side]);
    });

    test(`${side}: a long deliberate swipe at the end of wide content opens the drawer`, async () => {
      const h = await mount();
      h.own("content-end");
      h.touch("start", startX);
      h.touch("end", longEndX);
      expect(h.opened).toEqual([side]);
    });

    test(`${side}: vertical, short and non-edge gestures remain ignored`, async () => {
      const h = await mount();
      h.touch("start", startX);
      h.touch("end", endX, 300);
      h.touch("start", startX);
      h.touch("end", startX + 10);
      h.touch("start", 195);
      h.touch("end", endX);
      expect(h.opened).toEqual([]);
    });

    test(`${side}: a swipe toward the edge it started from is ignored`, async () => {
      const h = await mount();
      h.touch("start", startX);
      h.touch("end", side === "left" ? startX - 100 : startX + 100);
      expect(h.opened).toEqual([]);
    });
  }

  test("two fingers do not start a swipe", async () => {
    const h = await mount();
    const point = { pageX: 20, pageY: 100 };
    h.startWith([point, point]);
    h.touch("end", 140);
    expect(h.opened).toEqual([]);
  });

  test("unmounting drops a pending gesture", async () => {
    const h = await mount();
    h.touch("start", 20);
    await h.unmount();
    h.touch("end", 140);
    expect(h.opened).toEqual([]);
  });
});
