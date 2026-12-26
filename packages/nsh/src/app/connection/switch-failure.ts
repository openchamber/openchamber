import type { SwitchOutcome } from "openchamber-native";

import { t } from "../../lib/i18n";

export function switchFailure({ status, detail }: SwitchOutcome, label: string): string {
  if (status === "policy") return t("settings.machines.policyOff");
  if (status === "wrong-service") return `${label}: ${t("desktopHostSwitcher.status.wrongService")}`;
  if (status === "incompatible") return `${label}: ${t("desktopHostSwitcher.status.incompatible")}`;
  if (status === "relay" || status === "missing") return detail;
  return t("desktopHostSwitcher.toast.instanceUnreachable", { host: label });
}
