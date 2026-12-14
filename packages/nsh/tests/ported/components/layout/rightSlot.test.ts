import { expect, test } from "nsh/test";

import {
  createWorkStatusHost, registerWorkStatusHost, setChatCovered, setWorkStatusColumn, useRightSlotStore,
} from "../../../../src/ported/components/layout/rightSlot";

test("the layout and the panel can replace their slots without stale cleanup clearing them", () => {
  const first = createWorkStatusHost();
  const second = createWorkStatusHost();
  const detachFirst = registerWorkStatusHost(first);
  const detachSecond = registerWorkStatusHost(second);
  try {
    detachFirst();
    expect(useRightSlotStore.getState().workStatusHost).toBe(second);
    const renderFirst = () => null;
    const renderSecond = () => null;
    const disposeFirst = second.mount(renderFirst);
    const disposeSecond = second.mount(renderSecond);
    disposeFirst();
    expect(second.content()).toBe(renderSecond);
    disposeSecond();
    expect(second.content()).toBeNull();
  } finally {
    detachSecond();
  }
  expect(useRightSlotStore.getState().workStatusHost).toBeNull();
});

test("the column flags change atomically and unchanged updates report nothing", () => {
  const seen: boolean[][] = [];
  const off = useRightSlotStore.subscribe((state) => seen.push([state.workStatusReserved, state.workStatusBesidePanel, state.chatCovered]));
  try {
    setWorkStatusColumn(true, true);
    setWorkStatusColumn(true, true);
    setChatCovered(true);
    setChatCovered(true);
    expect(seen).toEqual([[true, true, false], [true, true, true]]);
  } finally {
    off();
    setWorkStatusColumn(false, false);
    setChatCovered(false);
  }
});
