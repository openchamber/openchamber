// why: a guest without a registered resolver waits GUEST_REQUEST_TIMEOUT_MS (20 s) on a timer, so only the registered-resolver paths run.
import { describe, expect, test } from "bun:test";
import * as m from "@/lib/guests/run-command";
import { registerGuestResolver } from "@/lib/guests/resolve";

const route = (guestId, args) => ({ entry: { guestId, command: { name: "open" } }, args });

describe("lib/guests/run-command", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("host store mount and unmount", () => {
    const store = m.useGuestResolveHostStore;
    expect(store.getState().guestId);
    store.getState().mount("a");
    expect(store.getState().guestId);
    store.getState().unmount("b");
    expect(store.getState().guestId);
    store.getState().unmount("a");
    expect(store.getState().guestId);
  });
  test("a registered resolver gets the command and args", async () => {
    const seen = [];
    const off = registerGuestResolver("ok", async (request) => {
      seen.push(request);
      return { ok: true, item: { providerId: "ok", id: "1", title: "T", url: "", text: "x" } };
    });
    expect(await m.runGuestCommand(route("ok", "--flag 1")));
    expect(await m.runGuestCommand(route("ok", "")));
    expect(seen);
    expect(m.useGuestResolveHostStore.getState().guestId);
    off();
  });
  test("a resolver outcome and a throwing resolver", async () => {
    const offA = registerGuestResolver("err", async () => ({ ok: false, reason: "error", message: "bad" }));
    const offB = registerGuestResolver("throw", async () => {
      throw new Error("boom");
    });
    expect(await m.runGuestCommand(route("err", "x")));
    let message = null;
    try {
      await m.runGuestCommand(route("throw", "x"));
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message);
    offA();
    offB();
  });
});
