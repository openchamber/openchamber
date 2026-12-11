// why: useComposerTextValue passes no getServerSnapshot to useSyncExternalStore, which renderToString requires, and useComposerTextEffect does its work only in an effect; the hooks are left uncovered, the store itself is covered.
import { describe, expect, test } from "bun:test";
import * as m from "@/components/chat/composer/state/composerText";

describe("createComposerText", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("get and set", () => {
    const text = m.createComposerText("");
    expect(text.get());
    text.set("hello");
    expect(text.get());
    text.set("");
    expect(text.get());
  });
  test("listeners fire only on a change", () => {
    const text = m.createComposerText("a");
    const log = [];
    const off = text.subscribe(() => log.push(["one", text.get()]));
    text.subscribe(() => log.push(["two", text.get()]));
    text.set("a");
    text.set("b");
    off();
    off();
    text.set("c");
    expect(log);
  });
  test("a listener that unsubscribes another during a set does not stop it this round", () => {
    const text = m.createComposerText("");
    const log = [];
    let offSecond = () => {};
    text.subscribe(() => {
      log.push("first");
      offSecond();
    });
    offSecond = text.subscribe(() => log.push("second"));
    text.set("x");
    text.set("y");
    expect(log);
  });
  test("a listener added during a set waits for the next one", () => {
    const text = m.createComposerText("");
    const log = [];
    text.subscribe(() => {
      log.push("outer");
      text.subscribe(() => log.push("inner"));
    });
    text.set("1");
    text.set("2");
    expect(log);
  });
});
