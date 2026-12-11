import { describe, expect, test } from "bun:test";
import * as m from "@/components/layout/rightSlot";

const plain = () => {
  const { workStatusHost, workStatusReserved, workStatusBesidePanel, chatCovered } = m.useRightSlotStore.getState();
  return { hasHost: workStatusHost !== null, workStatusReserved, workStatusBesidePanel, chatCovered };
};

describe("components/layout/rightSlot", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("initial state", () => {
    expect(plain());
  });
  test("setWorkStatusHost stores the node and skips the same node", () => {
    const node = { id: "host" };
    m.setWorkStatusHost(node);
    const after = m.useRightSlotStore.getState();
    expect([after.workStatusHost === node, plain()]);
    m.setWorkStatusHost(node);
    expect(m.useRightSlotStore.getState() === after);
    m.setWorkStatusHost(null);
    expect(plain());
  });
  test("setChatCovered changes state only on a new value", () => {
    m.setChatCovered(true);
    const covered = m.useRightSlotStore.getState();
    m.setChatCovered(true);
    expect([plain(), m.useRightSlotStore.getState() === covered]);
    m.setChatCovered(false);
    expect(plain());
  });
  test("setWorkStatusColumn", () => {
    m.setWorkStatusColumn(true, false);
    expect(plain());
    const reserved = m.useRightSlotStore.getState();
    m.setWorkStatusColumn(true, false);
    expect(m.useRightSlotStore.getState() === reserved);
    m.setWorkStatusColumn(true, true);
    expect(plain());
    m.setWorkStatusColumn(false, true);
    expect(plain());
    m.setWorkStatusColumn(false, false);
    expect(plain());
  });
});
