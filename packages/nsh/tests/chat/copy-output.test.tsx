import { expect, test } from "nsh/test";
import { copyWithHost } from "../../src/chat/contracts/clipboard";

test("copy passes the unchanged output to the host and reports its outcome", async () => {
  const output = "first\n  second\n";
  let received = "";
  expect(await copyWithHost(output, async (value) => {
    received = value;
    return "written";
  })).toEqual({ ok: true });
  expect(received).toBe(output);
  expect(await copyWithHost(output, async () => "requested")).toEqual({ ok: true });
  expect(await copyWithHost(output, async () => "failed")).toEqual({ ok: false });
  expect(await copyWithHost(output, async () => { throw new Error("clipboard unavailable"); })).toEqual({ ok: false });
});
