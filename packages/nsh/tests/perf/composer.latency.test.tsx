import { expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/fixtures/composer";
import { headless, openUnit } from "../helpers/open-unit";

type Key = { sent: number; handleMs: number; drawMs: number; length: number; js: number };

const INPUT = "id:composer-input";
const TYPED = "the quick brown fox jumps over the lazy dog";
const GAP_MS = 60;

let calls = 0;

async function typeTimed(app: App, text: string): Promise<Key[]> {
  const id = ++calls;
  await app.host.send("probe.type", { id, text, gap: GAP_MS });
  const done = () => JSON.parse(app.storage()[PROBE_KEY] ?? "{}");
  await app.waitUntil(() => done().id === id, { timeout: 30_000 });
  const result = done();
  if (result.error) throw new Error(result.error);
  return result.keys;
}

const quantile = (values: number[], q: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
};

function summary(name: string, keys: Key[]) {
  const pick = (f: (k: Key) => number) => {
    const values = keys.map(f).filter((v) => Number.isFinite(v));
    return { p50: +quantile(values, 0.5).toFixed(2), p95: +quantile(values, 0.95).toFixed(2), max: +Math.max(...values).toFixed(2) };
  };
  const line = {
    case: name,
    keys: keys.length,
    handle: pick((k) => k.handleMs),
    draw: pick((k) => k.drawMs),
    keyToFrame: pick((k) => k.handleMs + k.drawMs),
    keyToJs: pick((k) => k.js),
  };
  console.log(`LATENCY ${JSON.stringify(line)}`);
  return line;
}

test("typing latency: an empty prompt and a 50k prompt (macOS)", async () => {
  const app = await openUnit("composer");
  if (headless(app)) return;
  await app.type(INPUT, " ");
  await typeTimed(app, "warm up ");
  const empty = summary("empty", await typeTimed(app, TYPED));

  const big = "lorem ipsum dolor sit amet, consectetur adipiscing elit\n".repeat(900).slice(0, 50_000);
  await app.host.send("composer.fill", big);
  await app.waitUntil(() => app.value(INPUT)?.length === 50_000);
  await app.host.send("composer.focus");
  await typeTimed(app, "warm up ");
  const large = summary("50k", await typeTimed(app, TYPED));

  expect(app.value(INPUT)?.length).toBe(50_000 + "warm up ".length + TYPED.length);
  expect(empty.keyToFrame.p95).toBeLessThan(16);
  expect(large.keyToFrame.p95).toBeLessThan(16);
}, 120_000);
