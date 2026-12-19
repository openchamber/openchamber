import { expect, test } from "nsh/test";

import { retryRound } from "../../src/app/connection/retry-rounds";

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
