import { describe, expect, test } from "bun:test";
import { joinMachineRows } from "@/components/sections/machines/machine-rows";
const machine = (id) => ({ id, name: `Machine ${id}` });
const host = (id, nodeId) => ({ id, label: `Host ${id}`, nodeId });

describe("joinMachineRows", () => {
  test("empty", () => {
    expect(joinMachineRows([], []));
  });
  test("machines only", () => {
    expect(joinMachineRows([machine("m1"), machine("m2")], []));
  });
  test("hosts only", () => {
    expect(joinMachineRows([], [host("h1"), host("h2", "n9")]));
  });
  test("hosts joined to machines and leftovers", () => {
    expect(joinMachineRows([machine("m1"), machine("m2")], [host("h1", "m1"), host("h2", "m1"), host("h3"), host("h4", "m3"), host("h5", null)]));
  });
  test("host id colliding with prefix form", () => {
    expect(joinMachineRows([machine("host:x")], [host("x")]));
  });
  test("duplicate machine ids", () => {
    expect(joinMachineRows([machine("m1"), machine("m1")], [host("h1", "m1")]));
  });
});
