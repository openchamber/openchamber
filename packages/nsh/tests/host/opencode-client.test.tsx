import "../../src/host/install";
import { OpenCode } from "@opencode/client";
import { expect, test } from "nsh/test";

test("the SDK callable RPC factory owns its transport method in QuickJS", () => {
  const client = OpenCode.make({ baseUrl: "http://127.0.0.1" });
  expect(typeof client.rpc).toBe("function");
  expect(Object.hasOwn(client.rpc, "call")).toBe(true);
  expect(typeof client.rpc.call).toBe("function");
});
