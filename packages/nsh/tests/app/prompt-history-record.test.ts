import { describe, expect, test } from "nsh/test";

import { createInputHistoryIdentity, selectInputHistoryEntries, useInputHistoryStore } from "@/stores/useInputHistoryStore";

import { recordInputHistory } from "../../src/app/composer/prompt-history";
import { getRuntimeKey, switchRuntimeEndpoint } from "../../src/state/runtime-switch";

const entriesOf = (runtimeKey: string) => selectInputHistoryEntries(
  useInputHistoryStore.getState(),
  createInputHistoryIdentity(runtimeKey, "/work/app", "ses_fork"),
).map((entry) => entry.text);

describe("recording a sent prompt in the input history", () => {
  test("records under the runtime it was sent in, and nothing once another server took over", () => {
    useInputHistoryStore.getState().applyScope("session");
    switchRuntimeEndpoint({ apiBaseUrl: "http://first.test:3000", runtimeKey: "first" });
    expect(getRuntimeKey()).toBe("first");
    expect(recordInputHistory("first", "ses_fork", "/work/app", "kept")).toBe(true);
    expect(entriesOf("first")).toEqual(["kept"]);

    switchRuntimeEndpoint({ apiBaseUrl: "http://second.test:3000", runtimeKey: "second" });
    expect(recordInputHistory("first", "ses_fork", "/work/app", "sent before the switch")).toBe(false);
    expect(entriesOf("second")).toEqual([]);
    expect(entriesOf("first")).toEqual(["kept"]);
  });
});
