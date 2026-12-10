import { describe, expect, test } from "bun:test";
import { machinePlaceLabel } from "@/components/chat/machinePlaceLabel";
const t = (key, values) => `${key}${values ? ` ${JSON.stringify(values)}` : ""}`;

describe("machinePlaceLabel", () => {
  test("this computer", () => {
    expect(machinePlaceLabel(t, undefined));
  });
  test("named machine", () => {
    expect(machinePlaceLabel(t, "linux-vm"));
  });
  test("empty machine name", () => {
    expect(machinePlaceLabel(t, ""));
  });
  test("auto, named", () => {
    expect(machinePlaceLabel(t, "win-laptop", true));
  });
  test("auto, this computer", () => {
    expect(machinePlaceLabel(t, undefined, true));
  });
  test("auto, empty name", () => {
    expect(machinePlaceLabel(t, "", true));
  });
  test("unicode name", () => {
    expect(machinePlaceLabel(t, "Мак Юлі \uD83C\uDF4E"));
  });
});
