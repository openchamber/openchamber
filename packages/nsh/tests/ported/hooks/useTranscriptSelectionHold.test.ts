import { describe, expect, test } from "nsh/test";

import { createElement } from "../../../src/state/hooks/react";
import { act, createHookRoot } from "../../../src/state/hooks/roots";
import { useTranscriptSelectionHold } from "../../../src/ported/hooks/useTranscriptSelectionHold";
import type { TranscriptSelectionChange, TranscriptSelectionHoldEngine } from "../../../src/ported/hooks/useTranscriptSelectionHold";

type Log = { held: string[][]; released: string[][] };

function fakeEngine(keys: readonly string[]) {
  const log: Log = { held: [], released: [] };
  const engine: TranscriptSelectionHoldEngine = {
    rows: keys.map((key) => ({ key })),
    indexOfKey: (key) => keys.indexOf(key),
    hold: (held) => {
      const copy = [...held];
      log.held.push(copy);
      return () => { log.released.push(copy); };
    },
  };
  return { engine, log };
}

function select(anchor: string | null, focus: string | null, text = "selected"): TranscriptSelectionChange {
  return {
    text,
    anchor: anchor === null ? undefined : { key: anchor, offset: 0 },
    focus: focus === null ? undefined : { key: focus, offset: 1 },
  };
}

async function mount(engine: TranscriptSelectionHoldEngine) {
  const engineRef = { current: engine };
  const root = createHookRoot(null, null);
  let current: TranscriptSelectionChange | null = null;
  const Probe = () => {
    useTranscriptSelectionHold(engineRef, current);
    return null;
  };
  const show = (selection: TranscriptSelectionChange | null) => {
    current = selection;
    return act(() => root.render(createElement(Probe, {})));
  };
  await show(null);
  return { show, unmount: () => act(() => root.unmount()) };
}

describe("useTranscriptSelectionHold", () => {
  test("holds every row between the selection's ends, in either direction", async () => {
    const { engine, log } = fakeEngine(["a", "b", "c", "d", "e"]);
    const view = await mount(engine);
    await view.show(select("d", "b"));
    expect(log.held).toEqual([["b", "c", "d"]]);
    await view.unmount();
    expect(log.released).toEqual([["b", "c", "d"]]);
  });

  test("a growing selection keeps the rows it held and releases the previous hold after taking the new one", async () => {
    const { engine, log } = fakeEngine(["a", "b", "c", "d", "e"]);
    const view = await mount(engine);
    await view.show(select("b", "c"));
    await view.show(select("b", "e"));
    expect(log.held).toEqual([["b", "c"], ["b", "c", "d", "e"]]);
    expect(log.released).toEqual([["b", "c"]]);
  });

  test("the same rows are not held twice", async () => {
    const { engine, log } = fakeEngine(["a", "b", "c"]);
    const view = await mount(engine);
    await view.show(select("a", "b"));
    await view.show(select("b", "a"));
    expect(log.held).toEqual([["a", "b"]]);
  });

  test("an end outside the rows keeps the hold from the end inside them and the rows already held", async () => {
    const { engine, log } = fakeEngine(["a", "b", "c", "d"]);
    const view = await mount(engine);
    await view.show(select("b", "c"));
    await view.show(select(null, "d"));
    expect(log.held).toEqual([["b", "c"], ["b", "c", "d"]]);
  });

  test("a selection with neither end in a row changes nothing", async () => {
    const { engine, log } = fakeEngine(["a", "b"]);
    const view = await mount(engine);
    await view.show(select("a", "b"));
    await view.show(select(null, null));
    expect(log.held).toEqual([["a", "b"]]);
    expect(log.released).toEqual([]);
  });

  test("a cleared selection releases the hold", async () => {
    const { engine, log } = fakeEngine(["a", "b", "c"]);
    const view = await mount(engine);
    await view.show(select("a", "c"));
    await view.show(select(null, null, ""));
    expect(log.released).toEqual([["a", "b", "c"]]);
    await view.show(null);
    expect(log.released).toEqual([["a", "b", "c"]]);
  });

  test("keys the engine does not know hold nothing", async () => {
    const { engine, log } = fakeEngine(["a", "b"]);
    const view = await mount(engine);
    await view.show(select("x", "y"));
    expect(log.held).toEqual([]);
  });
});
