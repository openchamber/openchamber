import { describe, expect, test } from "bun:test";
import { claimFirstServerConnect, notifyFirstServerConnect, subscribeFirstServerConnect } from "@/sync/first-server-connect";
const owner = () => ({});

describe("claimFirstServerConnect", () => {
  test("first, repeat, switch, switch back", () => {
    const a = owner();
    expect([
      claimFirstServerConnect(a, "local"),
      claimFirstServerConnect(a, "local"),
      claimFirstServerConnect(a, "remote"),
      claimFirstServerConnect(a, "local")
    ]);
  });
  test("owners are independent", () => {
    const a = owner();
    const b = owner();
    expect([claimFirstServerConnect(a, "k"), claimFirstServerConnect(b, "k"), claimFirstServerConnect(a, "k")]);
  });
  test("empty runtime key", () => {
    const a = owner();
    expect([claimFirstServerConnect(a, ""), claimFirstServerConnect(a, "")]);
  });
});

describe("first server connect listeners", () => {
  test("notify with no listeners", () => {
    expect(notifyFirstServerConnect("x"));
  });
  test("subscribe, notify, unsubscribe", () => {
    const calls = [];
    const stopA = subscribeFirstServerConnect((key) => calls.push(`a:${key}`));
    const stopB = subscribeFirstServerConnect((key) => calls.push(`b:${key}`));
    notifyFirstServerConnect("local");
    stopA();
    notifyFirstServerConnect("remote");
    stopB();
    stopB();
    notifyFirstServerConnect("none");
    expect(calls);
  });
});
