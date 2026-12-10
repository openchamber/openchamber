import { describe, expect, test } from "bun:test";
import {
  finishConfigUpdate,
  getConfigUpdateSnapshot,
  startConfigUpdate,
  subscribeConfigUpdate,
  updateConfigUpdateMessage
} from "@/lib/configUpdate";

describe("config update state", () => {
  test("initial snapshot", () => {
    expect(getConfigUpdateSnapshot());
  });
  test("finish with nothing pending", () => {
    finishConfigUpdate();
    expect(getConfigUpdateSnapshot());
  });
  test("subscribe sends the current state at once", () => {
    const seen = [];
    const unsubscribe = subscribeConfigUpdate((state) => seen.push(state));
    expect(seen);
    unsubscribe();
  });
  test("start without a message uses the default", () => {
    const seen = [];
    const unsubscribe = subscribeConfigUpdate((state) => seen.push(state));
    startConfigUpdate();
    expect(getConfigUpdateSnapshot());
    finishConfigUpdate();
    expect(getConfigUpdateSnapshot());
    expect(seen);
    unsubscribe();
  });
  test("start with an empty message uses the default", () => {
    startConfigUpdate("");
    expect(getConfigUpdateSnapshot());
    finishConfigUpdate();
    expect(getConfigUpdateSnapshot());
  });
  test("nested starts and finishes", () => {
    const seen = [];
    const unsubscribe = subscribeConfigUpdate((state) => seen.push(state));
    startConfigUpdate("First");
    startConfigUpdate();
    expect(getConfigUpdateSnapshot());
    startConfigUpdate("Third");
    expect(getConfigUpdateSnapshot());
    finishConfigUpdate();
    expect(getConfigUpdateSnapshot());
    finishConfigUpdate();
    expect(getConfigUpdateSnapshot());
    finishConfigUpdate();
    expect(getConfigUpdateSnapshot());
    finishConfigUpdate();
    expect(getConfigUpdateSnapshot());
    expect(seen);
    unsubscribe();
  });
  test("update message while pending", () => {
    const seen = [];
    const unsubscribe = subscribeConfigUpdate((state) => seen.push(state));
    startConfigUpdate("Saving");
    updateConfigUpdateMessage("Saving");
    updateConfigUpdateMessage("Reloading");
    updateConfigUpdateMessage("Перезапуск \uD83D\uDD04");
    expect(getConfigUpdateSnapshot());
    finishConfigUpdate();
    expect(seen);
    unsubscribe();
  });
  test("update message while idle does not notify", () => {
    const seen = [];
    const unsubscribe = subscribeConfigUpdate((state) => seen.push(state));
    updateConfigUpdateMessage("Idle text");
    expect(getConfigUpdateSnapshot());
    updateConfigUpdateMessage("Idle text");
    expect(seen);
    startConfigUpdate();
    expect(getConfigUpdateSnapshot());
    finishConfigUpdate();
    expect(getConfigUpdateSnapshot());
    unsubscribe();
  });
  test("unsubscribed listener hears nothing", () => {
    const seen = [];
    const unsubscribe = subscribeConfigUpdate((state) => seen.push(state));
    unsubscribe();
    startConfigUpdate("Hidden");
    finishConfigUpdate();
    expect(seen);
  });
  test("two listeners", () => {
    const a = [];
    const b = [];
    const offA = subscribeConfigUpdate((state) => a.push(state));
    const offB = subscribeConfigUpdate((state) => b.push(state));
    startConfigUpdate("Both");
    offA();
    finishConfigUpdate();
    offB();
    expect([a, b]);
  });
});
