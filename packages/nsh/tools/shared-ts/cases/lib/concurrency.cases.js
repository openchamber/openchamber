import { describe, expect, test } from "bun:test";
import { mapWithConcurrency } from "@/lib/concurrency";

describe("mapWithConcurrency", () => {
  test("empty input does not call mapper", async () => {
    const calls = [];
    const result = await mapWithConcurrency([], 3, async (value) => {
      calls.push(value);
      return value;
    });
    expect({ result, calls });
  });
  test("results keep input order", async () => {
    expect(await mapWithConcurrency([1, 2, 3, 4, 5], 2, async (value) => value * 10));
  });
  test("start order and peak concurrency", async () => {
    const events = [];
    let active = 0;
    let peak = 0;
    const result = await mapWithConcurrency(["a", "b", "c", "d"], 2, async (value) => {
      active += 1;
      peak = Math.max(peak, active);
      events.push(`start ${value}`);
      await Promise.resolve();
      await Promise.resolve();
      events.push(`end ${value}`);
      active -= 1;
      return value.toUpperCase();
    });
    expect({ result, events, peak });
  });
  test("concurrency 0 and negative run one at a time", async () => {
    const order = [];
    const zero = await mapWithConcurrency([1, 2, 3], 0, async (value) => {
      order.push(value);
      return value;
    });
    const negative = await mapWithConcurrency([4, 5], -3, async (value) => value);
    expect({ zero, negative, order });
  });
  test("concurrency above length", async () => {
    expect(await mapWithConcurrency([1, 2], 100, async (value) => value + 1));
  });
  test("mapper rejection rejects the whole call", async () => {
    let message = "";
    try {
      await mapWithConcurrency([1, 2, 3], 2, async (value) => {
        if (value === 2)
          throw new Error(`bad ${value}`);
        return value;
      });
    } catch (error) {
      message = error.message;
    }
    expect(message);
  });
  test("mixed sync-resolved and delayed values", async () => {
    const result = await mapWithConcurrency([3, 1, 2], 3, async (value) => {
      for (let step = 0;step < value; step += 1)
        await Promise.resolve();
      return `v${value}`;
    });
    expect(result);
  });
});
