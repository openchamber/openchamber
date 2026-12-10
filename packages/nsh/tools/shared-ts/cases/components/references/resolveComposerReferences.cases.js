import { describe, expect, test } from "bun:test";
import { resolveComposerReferences, resolveReferenceLink } from "@/components/references/resolveComposerReferences";
const context = { provider: "github", instance: "github.com" };
const makeDeps = (log, overrides = {}) => ({
  context,
  sourceControl: {
    issueGet: async (ctx, number, project) => {
      log.push({ call: "issueGet", ctx, number, project });
      if (number === 404)
        return null;
      return {
        provider: "github",
        number,
        title: `Issue ${number}`,
        url: `https://x/issues/${number}`,
        project,
        author: number === 2 ? null : { username: "ann", avatarUrl: "https://a/ann" }
      };
    },
    issueComments: async (_ctx, number) => number === 1 ? [{ id: "c1", body: "hi" }] : [],
    changeRequestContext: async (ctx, number, options) => {
      log.push({ call: "changeRequestContext", ctx, number, options });
      if (number === 404)
        return { changeRequest: null };
      if (number === 500 && !ctx.linked)
        throw new Error("direct read failed");
      return {
        changeRequest: {
          provider: "github",
          number,
          title: `PR ${number}`,
          url: `https://x/pull/${number}`,
          head: "feature",
          base: "main",
          author: { username: "bob", avatarUrl: "https://a/bob" }
        },
        files: ["a.ts"]
      };
    },
    referenceDetail: async (ctx, query) => {
      log.push({ call: "referenceDetail", ctx, query });
      if (query.number === 1)
        return { connected: false };
      if (query.number === 2)
        return { connected: true, detail: null };
      return {
        connected: true,
        detail: {
          commentTotal: 2,
          comments: [
            { author: { login: "c" }, createdAt: "2024-01-01T00:00:00Z", url: "u1", body: "b1", answer: { chosen: true }, thread: { replies: [{ author: null, createdAt: "t", url: "u2", body: "r" }] } },
            { author: null, createdAt: "t2", url: "u3", body: "b2" }
          ]
        }
      };
    }
  },
  readTrackerDetail: async (provider, itemId, instance) => {
    log.push({ call: "readTrackerDetail", provider, itemId, instance });
    if (itemId === "BAD-1")
      throw new Error("tracker down");
    if (itemId === "STR-1")
      throw "plain string failure";
    return {
      identifier: itemId,
      title: `Item ${itemId}`,
      url: `https://t/${itemId}`,
      instance: instance ?? "",
      assignee: itemId === "ENG-2" ? { name: "dan", avatarUrl: "" } : itemId === "ENG-3" ? null : { name: "eve", avatarUrl: "https://a/eve" },
      comments: [{ body: "note" }]
    };
  },
  trackerName: (provider) => `Tracker(${provider})`,
  ...overrides
});
const repo = (reference, extra = {}) => ({
  source: "repository",
  includeDiff: false,
  reference: { provider: "github", sourceRepo: { owner: "Acme", repo: "App" }, author: null, ...reference },
  ...extra
});
const tracker = (id, instance) => ({
  source: "tracker",
  provider: "linear",
  item: { id, identifier: id, instance }
});
const discussion = (number) => repo({
  kind: "discussion",
  number,
  title: "Q",
  url: "https://x/d",
  state: "open",
  category: { name: "Q&A", emoji: null, answerable: true },
  answered: false,
  upvotes: 3,
  locked: false,
  author: { login: "zed", avatarUrl: "https://a/zed" },
  createdAt: "c",
  updatedAt: "u",
  labels: [{ name: "help" }],
  body: "text",
  bodyTruncated: false
});

describe("resolveComposerReferences", () => {
  test("empty selections", async () => {
    expect(await resolveComposerReferences([], makeDeps([])));
  });
  test("tracker items", async () => {
    const log = [];
    expect(await resolveComposerReferences([tracker("ENG-1", "acme"), tracker("ENG-2"), tracker("ENG-3")], makeDeps(log)));
    expect(log);
  });
  test("tracker failures", async () => {
    expect(await resolveComposerReferences([tracker("BAD-1", "Site"), tracker("STR-1")], makeDeps([])));
  });
  test("issue with and without author", async () => {
    const log = [];
    expect(await resolveComposerReferences([
      repo({ kind: "issue", number: 1 }),
      repo({ kind: "issue", number: 2 }),
      repo({ kind: "issue", number: 3, author: { login: "picked", avatarUrl: "https://a/p" } })
    ], makeDeps(log)));
    expect(log);
  });
  test("missing issue", async () => {
    expect(await resolveComposerReferences([repo({ kind: "issue", number: 404 })], makeDeps([])));
  });
  test("pull with diff", async () => {
    const log = [];
    expect(await resolveComposerReferences([repo({ kind: "pull", number: 7 }, { includeDiff: true })], makeDeps(log)));
    expect(log);
  });
  test("missing pull", async () => {
    expect(await resolveComposerReferences([repo({ kind: "pull", number: 404 })], makeDeps([])));
  });
  test("discussions", async () => {
    expect(await resolveComposerReferences([discussion(1), discussion(2), discussion(3)], makeDeps([])));
  });
  test("no context", async () => {
    expect(await resolveComposerReferences([repo({ kind: "issue", number: 1 })], makeDeps([], { context: null })));
  });
  test("context by directory", async () => {
    const log = [];
    const deps = makeDeps(log, {
      context: null,
      contextOf: (directory) => directory === "/known" ? { provider: "gitlab", instance: "gl" } : null
    });
    expect(await resolveComposerReferences([
      repo({ kind: "issue", number: 1 }, { directory: "/known" }),
      repo({ kind: "issue", number: 5 }, { directory: "/unknown" })
    ], deps));
    expect(log);
  });
});

describe("resolveReferenceLink", () => {
  test("tracker target", async () => {
    expect(await resolveReferenceLink({ source: "tracker", provider: "linear", identifier: "ENG-9", instance: "acme" }, makeDeps([])));
  });
  test("repository issue", async () => {
    const log = [];
    expect(await resolveReferenceLink({ source: "repository", provider: "github", instance: "github.com", owner: "o", repo: "r", kind: "issue", number: 1 }, makeDeps(log)));
    expect(log);
  });
  test("repository pull retried as linked", async () => {
    const log = [];
    expect(await resolveReferenceLink({ source: "repository", provider: "github", instance: "github.com", owner: "o", repo: "r", kind: "pull", number: 500 }, makeDeps(log)));
    expect(log);
  });
  test("wrong provider rejects", async () => {
    let message = "";
    try {
      await resolveReferenceLink({ source: "repository", provider: "gitlab", instance: "github.com", owner: "o", repo: "r", kind: "issue", number: 1 }, makeDeps([]));
    } catch (error) {
      message = error.message;
    }
    expect(message);
  });
  test("no context rejects", async () => {
    let message = "";
    try {
      await resolveReferenceLink({ source: "repository", provider: "github", instance: "github.com", owner: "o", repo: "r", kind: "issue", number: 1 }, makeDeps([], { context: null }));
    } catch (error) {
      message = error.message;
    }
    expect(message);
  });
  test("missing issue after linked retry rejects", async () => {
    let message = "";
    try {
      await resolveReferenceLink({ source: "repository", provider: "github", instance: "github.com", owner: "o", repo: "r", kind: "issue", number: 404 }, makeDeps([]));
    } catch (error) {
      message = error.message;
    }
    expect(message);
  });
  test("url resolving to a pull", async () => {
    expect(await resolveReferenceLink({
      source: "repository-url",
      provider: "github",
      instance: "github.com",
      resolve: async () => ({ provider: "github", instance: "github.com", owner: "o", repo: "r", kind: "pull", number: 7 })
    }, makeDeps([])));
  });
  test("url resolving to an issue", async () => {
    expect(await resolveReferenceLink({
      source: "repository-url",
      provider: "github",
      instance: "github.com",
      resolve: async () => ({ provider: "github", instance: "github.com", owner: "o", repo: "r", kind: "issue", number: 1 })
    }, makeDeps([])));
  });
  test("url resolving to nothing", async () => {
    expect(await resolveReferenceLink({
      source: "repository-url",
      provider: "github",
      instance: "github.com",
      resolve: async () => null
    }, makeDeps([])));
  });
});
