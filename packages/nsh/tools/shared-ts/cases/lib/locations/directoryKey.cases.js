import { expect, test } from "bun:test";
import { directoryKeyOn, locationOf, upstreamKeyOf } from "@/lib/locations/directoryKey";

test("a Windows path keeps its machine identity on a round trip", () => {
  const directory = "/nodes/abcdef123456/C:/repo";
  const location = locationOf(directory);
  expect(location.path).toBe("C:/repo");
  expect(directoryKeyOn(location, location.path)).toBe(directory);
});

test("space, node and local paths have distinct upstreams", () => {
  expect(["/spaces/abcdef123456/repo", "/nodes/abcdef123456/repo", "/repo"].map(upstreamKeyOf))
    .toEqual(["space:abcdef123456", "node:abcdef123456", "host"]);
});
