import "../../src/host/install";

import { describe, expect, test } from "nsh/test";

import { getNextRuns } from "@/lib/cron";

const utcTimes = (expression: string, zone: string) => getNextRuns(expression, zone).map((run) => run.toISOString().slice(11, 16));

describe("the next runs of a cron task", () => {
  test("a zone read through the formatter lists four runs", () => {
    expect(utcTimes("0 9 * * *", "Etc/UTC")).toEqual(["09:00", "09:00", "09:00", "09:00"]);
  });

  test("another timezone moves the same expression", () => {
    expect(utcTimes("0 9 * * *", "+09:00")).toEqual(["00:00", "00:00", "00:00", "00:00"]);
    expect(utcTimes("0 9 * * *", "+05:30")).toEqual(["03:30", "03:30", "03:30", "03:30"]);
    expect(utcTimes("0 9 * * *", "-05:00")).toEqual(["14:00", "14:00", "14:00", "14:00"]);
  });

  test("runs at midnight stay on their own day", () => {
    const runs = getNextRuns("0 0 1 * *", "+09:00");
    expect(runs.length).toBe(4);
    for (const run of runs) expect(new Date(run.getTime() + 9 * 3_600_000).toISOString().slice(8, 16)).toBe("01T00:00");
  });
});
