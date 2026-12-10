import { describe, expect, test } from "bun:test";
import { readMessageThroughAncestors } from "@/lib/opencode/message-ownership";

class NotFound extends Error {
  constructor(id) {
    super(`not found in ${id}`);
    this.name = "NotFound";
  }
}
const makeSource = (log, options) => {
  let checks = 0;
  return {
    readMessage: async (sessionID) => {
      log.push(["read", sessionID]);
      if (options.readThrows?.[sessionID])
        throw options.readThrows[sessionID];
      const message = options.messages?.[sessionID];
      if (message === undefined)
        throw new NotFound(sessionID);
      return message;
    },
    readParentID: async (sessionID) => {
      log.push(["parent", sessionID]);
      if (options.parentThrows?.[sessionID])
        throw options.parentThrows[sessionID];
      return options.parents?.[sessionID];
    },
    isNotFound: (error) => error instanceof NotFound,
    isCurrent: () => {
      checks += 1;
      return options.currentUntil === undefined || checks <= options.currentUntil;
    }
  };
};
const settle = async (run) => {
  try {
    return ["ok", await run()];
  } catch (error) {
    return ["error", error];
  }
};

describe("readMessageThroughAncestors", () => {
  test("found in the session itself", async () => {
    const log = [];
    expect(await settle(() => readMessageThroughAncestors("s1", makeSource(log, { messages: { s1: "m1" } }))));
    expect(log);
  });
  test("found in a grandparent", async () => {
    const log = [];
    const source = makeSource(log, { messages: { root: "from-root" }, parents: { child: "mid", mid: "root" } });
    expect(await settle(() => readMessageThroughAncestors("child", source)));
    expect(log);
  });
  test("no parent throws the first not-found", async () => {
    const log = [];
    const source = makeSource(log, { parents: { a: "b" } });
    expect(await settle(() => readMessageThroughAncestors("a", source)));
    expect(log);
  });
  test("parent cycle stops", async () => {
    const log = [];
    const source = makeSource(log, { parents: { a: "b", b: "a" } });
    expect(await settle(() => readMessageThroughAncestors("a", source)));
    expect(log);
  });
  test("self parent stops", async () => {
    const log = [];
    expect(await settle(() => readMessageThroughAncestors("x", makeSource(log, { parents: { x: "x" } }))));
    expect(log.length);
  });
  test("chain longer than the read cap", async () => {
    const log = [];
    const parents = {};
    for (let i = 0;i < 50; i += 1)
      parents[`s${i}`] = `s${i + 1}`;
    const source = makeSource(log, { parents, messages: { s40: "deep" } });
    expect(await settle(() => readMessageThroughAncestors("s0", source)));
    expect(log.length);
  });
  test("other read error is rethrown", async () => {
    const log = [];
    const source = makeSource(log, { readThrows: { a: new Error("boom") } });
    expect(await settle(() => readMessageThroughAncestors("a", source)));
    expect(log);
  });
  test("other parent error is rethrown", async () => {
    const log = [];
    const source = makeSource(log, { parentThrows: { a: new Error("parent boom") } });
    expect(await settle(() => readMessageThroughAncestors("a", source)));
  });
  test("not-found parent lookup stops and throws first not-found", async () => {
    const log = [];
    const source = makeSource(log, { parentThrows: { a: new NotFound("parent-a") } });
    expect(await settle(() => readMessageThroughAncestors("a", source)));
    expect(log);
  });
  test("runtime changes after a successful read with no prior not-found", async () => {
    const log = [];
    const source = makeSource(log, { messages: { a: "m" }, currentUntil: 0 });
    expect(await settle(() => readMessageThroughAncestors("a", source)));
  });
  test("runtime changes after a read in a parent", async () => {
    const log = [];
    const source = makeSource(log, { messages: { b: "m" }, parents: { a: "b" }, currentUntil: 2 });
    expect(await settle(() => readMessageThroughAncestors("a", source)));
    expect(log);
  });
  test("runtime changes after a miss", async () => {
    const log = [];
    const source = makeSource(log, { parents: { a: "b" }, currentUntil: 0 });
    expect(await settle(() => readMessageThroughAncestors("a", source)));
    expect(log);
  });
  test("runtime changes after the parent lookup", async () => {
    const log = [];
    const source = makeSource(log, { messages: { b: "m" }, parents: { a: "b" }, currentUntil: 1 });
    expect(await settle(() => readMessageThroughAncestors("a", source)));
    expect(log);
  });
});
