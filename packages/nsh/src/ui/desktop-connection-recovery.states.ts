import type { DesktopConnectionRecoveryProps } from "./desktop-connection-recovery";

type Action = "update" | "retry" | "local" | "remote";
type StateProps = Pick<DesktopConnectionRecoveryProps, "variant" | "hostLabel" | "hostUrl" | "isRetrying" | "serverUpdate">;
type HostPresentation = Pick<DesktopConnectionRecoveryProps, "descriptionHost" | "redactedHostUrl">;

type RecoveryState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  actions: readonly Action[];
  props: StateProps;
  host: HostPresentation;
};

const SWITCH_ACTIONS = ["local", "remote"] as const;
const RETRY_ACTIONS = ["retry", ...SWITCH_ACTIONS] as const;
const UPDATE_ACTIONS = ["update", ...RETRY_ACTIONS] as const;
const SERVER_URL = "https://recovery.example/connection";
const LONG_HOST = "خادم التطوير المشترك لمراجعة المشاريع واختبار التحديثات قبل النشر";
const LONG_URL = "https://recovery.example/connection/with/a/long/path/for/the/shared/development/server";

export const desktopRecoveryID = (state: string) => `desktop-connection-recovery-${state}`;

function frame(
  name: string,
  props: StateProps,
  actions: readonly Action[] = RETRY_ACTIONS,
  host: HostPresentation = {},
  geometry: { width?: number; height?: number; direction?: RecoveryState["direction"] } = {},
): RecoveryState {
  return {
    id: desktopRecoveryID(name),
    width: geometry.width ?? 396,
    height: geometry.height ?? 324,
    direction: geometry.direction ?? "ltr",
    actions,
    props,
    host,
  };
}

export const desktopConnectionRecoveryColumns: readonly (readonly RecoveryState[])[] = [
  [
    frame("local", { variant: "local-unavailable", hostLabel: "Ignored server", hostUrl: SERVER_URL }),
    frame("wrong-service", {
      variant: "remote-wrong-service",
      hostLabel: "https://fixture-user:fixture-password@wrong-service.example/?api_key=fixture-key",
      hostUrl: SERVER_URL,
    }, RETRY_ACTIONS, {
      descriptionHost: "https://wrong-service.example/?api_key=%5BREDACTED%5D",
      redactedHostUrl: SERVER_URL,
    }, { height: 372 }),
    frame("updating", { variant: "remote-incompatible", serverUpdate: { kind: "updating" } }, UPDATE_ACTIONS, {}, { height: 392 }),
    frame("refused-detail", {
      variant: "remote-incompatible",
      serverUpdate: { kind: "refused", error: "The managed service could not be restarted after installing the release." },
    }, UPDATE_ACTIONS, {}, { height: 520 }),
    frame("narrow", { variant: "remote-unreachable", hostLabel: LONG_HOST, hostUrl: LONG_URL },
      RETRY_ACTIONS, { descriptionHost: LONG_HOST, redactedHostUrl: LONG_URL }, { width: 320, height: 432 }),
    frame("no-actions", { variant: "remote-unreachable" }, [], {}, { height: 256 }),
  ],
  [
    frame("compatible-update", { variant: "remote-incompatible", hostLabel: "  Build server  ", hostUrl: SERVER_URL },
      UPDATE_ACTIONS, { descriptionHost: "Build server", redactedHostUrl: SERVER_URL }, { height: 448 }),
    frame("remote-missing", { variant: "remote-missing" }, RETRY_ACTIONS, {}, { height: 280 }),
    frame("retrying", { variant: "remote-incompatible", isRetrying: true }, UPDATE_ACTIONS, {}, { height: 368 }),
    frame("refused", { variant: "remote-incompatible", serverUpdate: { kind: "refused", error: null } },
      UPDATE_ACTIONS, {}, { height: 488 }),
    frame("rtl", { variant: "remote-wrong-service" }, SWITCH_ACTIONS, {}, { direction: "rtl", height: 296 }),
    frame("local-only", { variant: "missing-default-host" }, ["local"], {}, { height: 276 }),
  ],
  [
    frame("unreachable", { variant: "remote-unreachable", hostLabel: "   ", hostUrl: `${SERVER_URL}?token=fixture-token` },
      RETRY_ACTIONS, { redactedHostUrl: `${SERVER_URL}?token=%5BREDACTED%5D` }, { height: 400 }),
    frame("missing-default", { variant: "missing-default-host", hostLabel: "Ignored server", hostUrl: SERVER_URL },
      RETRY_ACTIONS, {}, { height: 280 }),
    frame("without-update", { variant: "remote-incompatible", serverUpdate: { kind: "auth" } }),
    frame("auth", { variant: "remote-incompatible", serverUpdate: { kind: "auth" } },
      UPDATE_ACTIONS, {}, { height: 504 }),
    frame("timeout", { variant: "remote-incompatible", serverUpdate: { kind: "timeout" } },
      UPDATE_ACTIONS, {}, { height: 504 }),
    frame("remote-only", { variant: "missing-default-host" }, ["remote"], {}, { height: 276 }),
  ],
];

export const desktopConnectionRecoveryStates = desktopConnectionRecoveryColumns.flat();
