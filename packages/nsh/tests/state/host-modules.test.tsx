import { expect, test } from "nsh/test";

import { getRuntimeKey, switchRuntimeEndpoint } from "@/lib/runtime-switch";
import { getSafeStorage } from "@/stores/utils/safeStorage";
import { create } from "zustand";
import * as port from "../../src/state/runtime-switch";
import { localStorage } from "../../src/state/storage";

test("packages/ui's specifiers load the host modules", () => {
  expect(getRuntimeKey).toBe(port.getRuntimeKey);
  switchRuntimeEndpoint({ apiBaseUrl: "https://host.test", runtimeKey: "host-runtime" });
  expect(getRuntimeKey()).toBe("host-runtime");

  getSafeStorage().setItem("host-key", "value");
  expect(localStorage.getItem("host-key")).toBe("value");

  const useCount = create<{ count: number }>()(() => ({ count: 1 }));
  expect(useCount((state) => state.count)).toBe(1);
  useCount.setState({ count: 2 });
  expect(useCount.getState().count).toBe(2);
});
