import { computed, context } from "nsh";
import type { Accessor, JSX } from "nsh";

import type { useMachineSettingsSupport } from "@/hooks/useMachineSettingsSupport";
import type { NodeMark } from "@/lib/locations/nodes-store";
import type { SettingsTargetArea, useSettingsTarget } from "@/lib/settings/machine-target";

import { t } from "../lib/i18n";
import { SettingsMachineUnavailable } from "./settings-machine-unavailable";
import type { MachineUnavailableReason, SettingsMachineUnavailableProps } from "./settings-machine-unavailable";

export const SettingsTargetAreaContext = context<Accessor<SettingsTargetArea>>(() => "opencode");
export const MachineCredentialLock = context<Accessor<string | null>>(() => null);
export const SettingsDirectoryContext = context<Accessor<string | null | undefined>>(() => undefined);

type Target = Pick<ReturnType<typeof useSettingsTarget>, "machine" | "available" | "pending" | "routeDirectory">;
type Support = ReturnType<typeof useMachineSettingsSupport>["support"];

export type SettingsMachineTargetProps = {
  area: SettingsTargetArea;
  scope: "checkout" | "machine";
  children?: JSX.Element;
  target?: Target;
  node?: Pick<NodeMark, "name" | "reach" | "projectsKnown">;
  support?: Support;
  runtimeKey?: string;
  retryMachine?: (machine: string) => Promise<void>;
  refreshRecentGlobalSessions?: () => void | Promise<void>;
  retrySupport?: () => void;
  onSelectTarget?: SettingsMachineUnavailableProps["onSelectTarget"];
  projectSelector?: SettingsMachineUnavailableProps["projectSelector"];
  testID?: string;
};

const LOCAL_TARGET: Target = { machine: null, available: true, pending: false, routeDirectory: null };

function unavailableReason(target: Target, node: SettingsMachineTargetProps["node"], support: Support): MachineUnavailableReason | "pending" | null {
  if (!target.available) {
    if (target.pending || (target.machine && node?.reach === "checking")) return "pending";
    if (target.machine && node?.reach !== "online") {
      if (node?.reach === "needs_update") return "outdated";
      if (node?.reach === "refused") return "forbidden";
      return "offline";
    }
    return target.machine && node?.projectsKnown === false ? "failed" : "checkout";
  }
  if (!target.machine) return null;
  if (support?.machine !== target.machine) return "pending";
  if (support.status === "unsupported") return "outdated";
  if (support.status === "forbidden" || support.status === "failed") return support.status;
  return null;
}

export function SettingsMachineTarget(props: SettingsMachineTargetProps) {
  const target = () => props.target ?? LOCAL_TARGET;
  const support = () => props.support && (props.runtimeKey === undefined || props.runtimeKey === props.support.runtime) ? props.support : null;
  const machineName = () => target().machine ? props.node?.name || target().machine : null;
  const lock = () => target().machine && support()?.enterpriseMode !== false ? machineName() : null;
  const key = () => JSON.stringify([props.runtimeKey, target().routeDirectory]);
  const unavailable = computed(() => unavailableReason(target(), props.node, support()));
  const content = () => {
    const reason = unavailable();
    if (reason === "pending") return null;
    if (reason) return (
      <SettingsMachineUnavailable
        area={props.area}
        machine={target().machine}
        name={machineName() ?? t("settings.machines.thisComputer")}
        reason={reason}
        onRetry={() => {
          const { machine, available } = target();
          if (machine) {
            void (props.retryMachine?.(machine) ?? Promise.resolve()).catch(() => undefined).then(() => props.refreshRecentGlobalSessions?.());
          } else if (!available) void props.refreshRecentGlobalSessions?.();
          props.retrySupport?.();
        }}
        onSelectTarget={props.onSelectTarget}
        projectSelector={props.projectSelector}
        testID={props.testID}
      />
    );
    return (
      <Each of={[key()]} key={(identity) => identity}>
        {() => (
          <MachineCredentialLock.Provider value={lock}>
            <SettingsDirectoryContext.Provider value={() => target().routeDirectory}>
              {props.children}
            </SettingsDirectoryContext.Provider>
          </MachineCredentialLock.Provider>
        )}
      </Each>
    );
  };
  return <SettingsTargetAreaContext.Provider value={() => props.area}>{content}</SettingsTargetAreaContext.Provider>;
}
