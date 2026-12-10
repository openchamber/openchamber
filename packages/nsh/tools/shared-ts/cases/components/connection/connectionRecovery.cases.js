import { afterEach, expect, test } from "bun:test";
import { hasReachedCurrentServer, isChatActionUnavailable, registerConnectionNoticeHost, useConnectionRecoveryStore } from "@/components/connection/connectionRecovery";

afterEach(() => {
  useConnectionRecoveryStore.setState({ reached: false, actionsUnavailable: false });
});

test("before reaching a server the flags start clear", () => {
  expect(hasReachedCurrentServer()).toBe(false);
  expect(isChatActionUnavailable()).toBe(false);
});

test("reaching a server and disabling chat actions are independent", () => {
  useConnectionRecoveryStore.setState({ reached: true });
  expect(hasReachedCurrentServer()).toBe(true);
  expect(isChatActionUnavailable()).toBe(false);
  useConnectionRecoveryStore.setState({ actionsUnavailable: true });
  expect(hasReachedCurrentServer()).toBe(true);
  expect(isChatActionUnavailable()).toBe(true);
  useConnectionRecoveryStore.setState({ reached: false });
  expect(hasReachedCurrentServer()).toBe(false);
  expect(isChatActionUnavailable()).toBe(true);
});

test("registering no notice host returns no cleanup", () => {
  expect(registerConnectionNoticeHost(null));
});

test("a registered host's cleanup runs whether or not it is still the host", () => {
  const first = { id: "first" };
  const second = { id: "second" };
  const cleanupFirst = registerConnectionNoticeHost(first);
  const cleanupSecond = registerConnectionNoticeHost(second);
  expect(cleanupFirst());
  expect(cleanupSecond());
  expect(cleanupSecond());
});
