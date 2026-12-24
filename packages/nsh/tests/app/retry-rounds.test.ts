import { expect, test } from "nsh/test";

import { attemptWithProject, retryRound } from "../../src/app/connection/retry-rounds";

/** A startup that succeeds on the given attempt, and loses its place to a newer one after `replacedAfter`. */
async function round({ succeedsAt, replacedAfter = Number.POSITIVE_INFINITY }: { succeedsAt: number; replacedAfter?: number }) {
  const pauses: number[] = [];
  let attempts = 0;
  const failed = await retryRound({
    attempt: async () => { attempts += 1; },
    succeeded: () => attempts >= succeedsAt,
    current: () => attempts < replacedAfter,
    wait: async (ms) => { pauses.push(ms); },
  });
  return { failed, attempts, pauses };
}

test("startup keeps trying with React's pauses and stops at the first success", async () => {
  expect(await round({ succeedsAt: 4 })).toEqual({ failed: false, attempts: 4, pauses: [1000, 1000, 2000] });
});

test("startup gives up after ten retries", async () => {
  const { failed, attempts, pauses } = await round({ succeedsAt: Number.POSITIVE_INFINITY });
  expect({ failed, attempts, longest: Math.max(...pauses) }).toEqual({ failed: true, attempts: 11, longest: 4000 });
});

test("a startup a newer one replaced stops without reporting a failure", async () => {
  expect(await round({ succeedsAt: Number.POSITIVE_INFINITY, replacedAfter: 2 })).toEqual({ failed: false, attempts: 2, pauses: [1000] });
});

/** A startup whose first try ends before the project list is there. */
async function lateStart({ arrives, fails }: { arrives: boolean; fails: boolean }) {
  let tries = 0;
  let initialized = false;
  await attemptWithProject({
    initialize: async () => { tries += 1; initialized = true; },
    withoutCatalog: () => tries === 1,
    lateProject: async () => arrives,
    current: () => true,
    failed: () => fails && tries === 2,
    reopen: () => { initialized = false; },
  });
  return { tries, initialized };
}

test("a startup that ended before its project was known counts only once that project loads", async () => {
  expect(await lateStart({ arrives: true, fails: true })).toEqual({ tries: 2, initialized: false });
  expect(await lateStart({ arrives: true, fails: false })).toEqual({ tries: 2, initialized: true });
});

test("a server without projects stays started", async () => {
  expect(await lateStart({ arrives: false, fails: true })).toEqual({ tries: 1, initialized: true });
});
