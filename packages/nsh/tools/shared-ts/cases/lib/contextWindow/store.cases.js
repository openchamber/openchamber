import { expect, test } from "bun:test";
import { useContextWindowStore } from "@/lib/contextWindow/store";

test("the followed directory updates independently of the owner’s detach state", () => {
  const initial = useContextWindowStore.getState();
  const updates = [];
  const unsubscribe = useContextWindowStore.subscribe((state) => updates.push(state));
  try {
    useContextWindowStore.setState({ detached: true });
    useContextWindowStore.setState({ followedDirectory: "/project" });
    useContextWindowStore.setState({ followedDirectory: null });
    expect(updates).toEqual([
      { detached: true, followedDirectory: null },
      { detached: true, followedDirectory: "/project" },
      { detached: true, followedDirectory: null },
    ]);
  } finally {
    unsubscribe();
    useContextWindowStore.setState(initial);
  }
});
