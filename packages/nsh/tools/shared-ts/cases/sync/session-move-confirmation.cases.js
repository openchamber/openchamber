import { describe, expect, test } from "bun:test";
import { noteSessionMoveEvent, requestSessionMove } from "@/sync/session-move-confirmation";

describe("requestSessionMove", () => {
  test("no move event", async () => {
    expect(await requestSessionMove("s1", async () => {}));
  });
  test("move event during send", async () => {
    expect(await requestSessionMove("s2", async () => {
      noteSessionMoveEvent("s2", "/new/dir");
    }));
  });
  test("last event wins", async () => {
    expect(await requestSessionMove("s3", async () => {
      noteSessionMoveEvent("s3", "/first");
      noteSessionMoveEvent("s3", "C:\\second");
    }));
  });
  test("event for another session is ignored", async () => {
    expect(await requestSessionMove("s4", async () => {
      noteSessionMoveEvent("other", "/x");
    }));
  });
  test("event before and after the request is ignored", async () => {
    noteSessionMoveEvent("s5", "/before");
    const result = await requestSessionMove("s5", async () => {});
    noteSessionMoveEvent("s5", "/after");
    expect([result, await requestSessionMove("s5", async () => {})]);
  });
  test("empty destination", async () => {
    expect(await requestSessionMove("s6", async () => {
      noteSessionMoveEvent("s6", "");
    }));
  });
  test("failing send rejects and clears", async () => {
    const error = await requestSessionMove("s7", async () => {
      noteSessionMoveEvent("s7", "/x");
      throw new Error("refused");
    }).catch((e) => e.message);
    expect([error, await requestSessionMove("s7", async () => {})]);
  });
});
