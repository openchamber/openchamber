import { describe, expect, test } from "bun:test";
import { machineConnectProblemText } from "@/components/sections/account/machineConnectProblem";
const t = (key, params) => `${key} ${JSON.stringify(params)}`;

describe("machineConnectProblemText", () => {
  for (const problem of ["machine_not_enrolled", "device_not_member", "bad_proof", "route_refused", "failed", "unknown"]) {
    test(problem, () => {
      expect(machineConnectProblemText(t, problem, "Studio Mac"));
    });
  }
  test("unicode machine name", () => {
    expect(machineConnectProblemText(t, "bad_proof", "Ноутбук \uD83D\uDCBB"));
  });
  test("empty machine name", () => {
    expect(machineConnectProblemText(t, "route_refused", ""));
  });
});
