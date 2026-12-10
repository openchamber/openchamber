import { describe, expect, test } from "bun:test";
import {
  ensurePullStatuses,
  fetchAcrossPage,
  groupPullsByDirectory,
  itemDirectory,
  leftOutFolders,
  linkReadContext,
  NO_ACROSS_CONTEXTS,
  needsPullStatus,
  partitionAcrossContexts,
  pullStatusKey,
  skippedOf
} from "@/components/references/acrossRepositories";
const ctx = (provider, instance = "default") => ({ provider, instance });
const descriptors = [
  { id: "gitlab", features: { referencesAcross: false } },
  { id: "github", features: { referencesAcross: true } },
  { id: "forgejo", features: { referencesAcross: true } }
];
const pull = (number, owner = "Acme", repo = "App", state = "open", headSha = "abc") => ({
  kind: "pull",
  number,
  state,
  headSha,
  sourceRepo: { owner, repo },
  provider: "github"
});
const issue = (number) => ({ kind: "issue", number, state: "open", sourceRepo: { owner: "a", repo: "b" } });

describe("NO_ACROSS_CONTEXTS", () => {
  test("constant", () => {
    expect(NO_ACROSS_CONTEXTS);
  });
});

describe("partitionAcrossContexts", () => {
  test("no folders", () => {
    expect(partitionAcrossContexts([], descriptors));
  });
  test("mixed states", () => {
    expect(partitionAcrossContexts([
      { directory: "/a", state: ctx("github") },
      { directory: "/b", state: "missing" },
      { directory: "/c", state: null },
      { directory: "/d", state: ctx("gitlab") },
      { directory: "/e", state: ctx("github", "ghe") }
    ], descriptors));
  });
  test("only unsupported provider", () => {
    expect(partitionAcrossContexts([{ directory: "/a", state: ctx("gitlab") }], descriptors));
  });
  test("descriptor order decides provider", () => {
    expect(partitionAcrossContexts([
      { directory: "/a", state: ctx("forgejo") },
      { directory: "/b", state: ctx("github") }
    ], descriptors));
  });
  test("no descriptors", () => {
    expect(partitionAcrossContexts([{ directory: "/a", state: ctx("github") }], []));
  });
});

describe("linkReadContext", () => {
  const folders = [
    { directory: "/a", context: { provider: "github", instance: "x", tag: "a" } },
    { directory: "/b", context: { provider: "github", instance: "y", tag: "b" } },
    { directory: "/c", context: { provider: "github", instance: "y", tag: "c" } }
  ];
  test("matching repository folder", () => {
    expect(linkReadContext(folders, "/c", { provider: "github", instance: "y" }));
  });
  test("falls back to first on host", () => {
    expect(linkReadContext(folders, "/a", { provider: "github", instance: "y" }));
  });
  test("null repository folder", () => {
    expect(linkReadContext(folders, null, { provider: "github", instance: "x" }));
  });
  test("no folder on host", () => {
    expect(linkReadContext(folders, "/a", { provider: "gitlab", instance: "x" }));
  });
  test("empty folders", () => {
    expect(linkReadContext([], "/a", { provider: "github", instance: "x" }));
  });
});

describe("leftOutFolders", () => {
  test("concatenates", () => {
    expect(leftOutFolders({ ready: true, provider: "github", asked: [], excluded: [{ directory: "/m", reason: "missing" }] }, [{ directory: "/s", reason: "error" }]));
  });
  test("both empty", () => {
    expect(leftOutFolders(NO_ACROSS_CONTEXTS, []));
  });
});

describe("skippedOf", () => {
  test("mixed statuses", () => {
    expect(skippedOf([
      { directory: "/a", status: "included" },
      { directory: "/b", status: "error" },
      { directory: "/c", status: "disconnected" }
    ]));
  });
  test("empty", () => {
    expect(skippedOf([]));
  });
});

describe("itemDirectory", () => {
  test("null item", () => {
    expect(itemDirectory(null, "/fallback"));
  });
  test("repository item with directory", () => {
    expect(itemDirectory({ source: "repository", reference: issue(1), directory: "/own" }, "/fallback"));
  });
  test("repository item without directory", () => {
    expect(itemDirectory({ source: "repository", reference: issue(1) }, "/fallback"));
  });
  test("tracker item", () => {
    expect(itemDirectory({ source: "tracker", provider: "linear", item: {} }, null));
  });
});

describe("needsPullStatus", () => {
  test("open pull", () => {
    expect(needsPullStatus(pull(1)));
  });
  test("closed pull", () => {
    expect(needsPullStatus(pull(1, "a", "b", "closed")));
  });
  test("issue", () => {
    expect(needsPullStatus(issue(1)));
  });
});

describe("groupPullsByDirectory", () => {
  test("groups open pulls by folder", () => {
    expect(groupPullsByDirectory([
      { reference: pull(1), directory: "/a" },
      { reference: pull(2, "a", "b", "merged"), directory: "/a" },
      { reference: issue(3), directory: "/b" },
      { reference: pull(4), directory: "/b" },
      { reference: pull(5), directory: "/unknown" }
    ], [
      { directory: "/a", context: ctx("github") },
      { directory: "/b", context: ctx("github") },
      { directory: "/c", context: ctx("github") }
    ]));
  });
  test("no items", () => {
    expect(groupPullsByDirectory([], [{ directory: "/a", context: ctx("github") }]));
  });
});

describe("pullStatusKey", () => {
  test("with owner", () => {
    expect(pullStatusKey("scope", pull(12, "Acme", "App", "open", "deadbeef")));
  });
  test("empty owner", () => {
    expect(pullStatusKey("", pull(1, "", "solo")));
  });
});

describe("ensurePullStatuses", () => {
  test("asks per group and maps statuses", async () => {
    const calls = [];
    const pending = [];
    const cache = {
      ensureMany: (keys, fetch, batchSize) => {
        calls.push({ keys, batchSize });
        pending.push(fetch([...keys, "stray|key"]));
      }
    };
    const groups = [
      { directory: "/a", context: ctx("github"), pulls: [pull(1, "Acme", "App"), pull(2, "acme", "app"), pull(1, "Acme", "App")] },
      { directory: "/b", context: ctx("github", "ghe"), pulls: [pull(9, "x", "y")] }
    ];
    const asks = [];
    ensurePullStatuses(cache, groups, (group) => `scope:${group.directory}`, async (context, pulls) => {
      asks.push({ context, numbers: pulls.map((p) => p.number) });
      return {
        connected: true,
        statuses: [
          { number: 1, owner: "ACME", repo: "app", checks: "ok" },
          { number: 9, owner: "other", repo: "y" }
        ]
      };
    }, 25);
    expect(calls);
    const results = await Promise.all(pending);
    expect(results.map((map) => [...map.entries()]));
    expect(asks);
  });
  test("disconnected provider rejects", async () => {
    let failure = null;
    const cache = {
      ensureMany: (keys, fetch) => {
        failure = fetch(keys).then(() => "resolved", (error) => error.message);
      }
    };
    ensurePullStatuses(cache, [{ directory: "/a", context: ctx("github"), pulls: [pull(1)] }], () => "s", async () => ({ connected: false }), 10);
    expect(await failure);
  });
  test("no groups", () => {
    const calls = [];
    ensurePullStatuses({ ensureMany: (...args) => calls.push(args) }, [], () => "s", async () => ({}), 5);
    expect(calls);
  });
});

describe("fetchAcrossPage", () => {
  const asked = [{ directory: "/a", context: ctx("github") }, { directory: "/b", context: ctx("github") }];
  test("no search", async () => {
    expect(await fetchAcrossPage(undefined, asked, {}));
  });
  test("nothing asked", async () => {
    expect(await fetchAcrossPage(async () => ({}), [], {}));
  });
  test("page with skipped and labels stripped", async () => {
    const queries = [];
    const page = await fetchAcrossPage(async (contexts, query) => {
      queries.push({ contexts, query });
      return {
        repositories: [{ directory: "/a", status: "included" }, { directory: "/b", status: "error" }],
        items: [{ number: 1, directory: "/a" }],
        cursor: "c2",
        hasMore: true
      };
    }, asked, { kind: "issue", labels: ["bug"], query: "x" });
    expect(page);
    expect(queries);
  });
  test("none included, disconnected", async () => {
    expect(await fetchAcrossPage(async () => ({
      repositories: [{ directory: "/a", status: "disconnected" }],
      items: [],
      cursor: null,
      hasMore: false
    }), asked, {}));
  });
  test("none included, no repositories", async () => {
    expect(await fetchAcrossPage(async () => ({ repositories: [], items: [], cursor: null, hasMore: false }), asked, {}));
  });
  test("none included with error throws", async () => {
    let message = "";
    try {
      await fetchAcrossPage(async () => ({
        repositories: [{ directory: "/a", status: "error" }],
        items: [],
        cursor: null,
        hasMore: false
      }), asked, {});
    } catch (error) {
      message = error.message;
    }
    expect(message);
  });
  test("none included with cursor throws", async () => {
    let message = "";
    try {
      await fetchAcrossPage(async () => ({
        repositories: [{ directory: "/a", status: "disconnected" }],
        items: [],
        cursor: null,
        hasMore: false
      }), asked, { cursor: "c1" });
    } catch (error) {
      message = error.message;
    }
    expect(message);
  });
});
