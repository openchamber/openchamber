import { DesktopHosts, ServerSwitch } from "openchamber-native";

import type { GateStatus, SessionAuthHost } from "../../ui/session-auth-gate";
import { HostSwitcher } from "./host-switcher";
import { webSessionAuth } from "./web-session-auth";

const GATE_FOR_ANSWER: ReadonlyMap<string, GateStatus> = new Map<string, GateStatus>([
  ["ok", { kind: "authenticated" }],
  ["locked", { kind: "locked" }],
  ["rate-limited", { kind: "rate-limited" }],
]);

export function remoteSessionAuth(): SessionAuthHost {
  const { passkeyStatus: _status, authenticatePasskey: _authenticate, registerPasskey: _register, AccountSignIn: _account, ...shared } = webSessionAuth();
  return {
    ...shared,
    showHostSwitcher: true,
    HostSwitcher,
    supportsPasskeys: false,
    submitPassword: async (password, trustDevice) => GATE_FOR_ANSWER.get(await ServerSwitch.signIn(password, trustDevice, DesktopHosts.installId(crypto.randomUUID()))) ?? { kind: "error" },
  };
}
