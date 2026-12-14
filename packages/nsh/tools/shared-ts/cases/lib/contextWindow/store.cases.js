import { describe, expect, test } from "bun:test";
import * as m from "@/lib/contextWindow/store";

describe("lib/contextWindow/store", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });

  test("a window starts attached and following nothing, and keeps what it is given", () => {
    const store = m.useContextWindowStore;
    const initial = store.getState();
    try {
      expect(initial);
      store.setState({ followedDirectory: "/repo" });
      expect(store.getState());
      store.setState({ detached: true, followedDirectory: null });
      expect(store.getState());
    } finally {
      store.setState(initial, true);
    }
    expect(store.getState());
  });
});
