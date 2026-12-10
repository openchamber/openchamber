import { describe, expect, test } from "bun:test";
import { sshPhaseLabelKey, sshPhaseToHostStatus } from "@/components/desktop/desktopSshPhase";
const PHASES = [
  "ready",
  "error",
  "degraded",
  "config_resolved",
  "auth_check",
  "master_connecting",
  "remote_probe",
  "installing",
  "updating",
  "server_detecting",
  "server_starting",
  "forwarding",
  "idle",
  "something_new",
  "",
  undefined
];

describe("sshPhaseLabelKey", () => {
  for (const phase of PHASES) {
    test(`phase ${String(phase)}`, () => {
      expect(sshPhaseLabelKey(phase));
    });
  }
});

describe("sshPhaseToHostStatus", () => {
  for (const phase of PHASES) {
    test(`phase ${String(phase)}`, () => {
      expect(sshPhaseToHostStatus(phase));
    });
  }
});
