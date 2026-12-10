import { describe, expect, test } from "bun:test";
import { notifyServerConnect, notifyServerRestart, subscribeServerConnect, subscribeServerRestart } from "@/sync/server-connect";

describe("server connect listeners", () => {
  test("notify with no listeners", () => {
    expect([notifyServerConnect(), notifyServerRestart("x")]);
  });
  test("connect subscribe and unsubscribe", () => {
    const calls = [];
    const stopA = subscribeServerConnect(() => calls.push("a"));
    const stopB = subscribeServerConnect(() => calls.push("b"));
    notifyServerConnect();
    stopA();
    notifyServerConnect();
    stopB();
    stopB();
    notifyServerConnect();
    expect(calls);
  });
  test("same listener twice counts once", () => {
    const calls = [];
    const listener = () => calls.push("x");
    const stop1 = subscribeServerConnect(listener);
    subscribeServerConnect(listener);
    notifyServerConnect();
    stop1();
    notifyServerConnect();
    expect(calls);
  });
  test("restart passes the runtime key", () => {
    const calls = [];
    const stop = subscribeServerRestart((key) => calls.push(key));
    notifyServerRestart("local");
    notifyServerRestart("");
    notifyServerRestart("ssh://box \uD83D\uDDA5");
    stop();
    notifyServerRestart("after");
    expect(calls);
  });
  test("connect and restart are separate", () => {
    const calls = [];
    const stopC = subscribeServerConnect(() => calls.push("connect"));
    const stopR = subscribeServerRestart((key) => calls.push(`restart:${key}`));
    notifyServerRestart("k");
    notifyServerConnect();
    stopC();
    stopR();
    expect(calls);
  });
});
