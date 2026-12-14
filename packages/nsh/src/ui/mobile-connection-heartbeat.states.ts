export type HeartbeatState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  latency: number | null | undefined;
  statusKey?: "mobile.instances.status.connectedDirect" | "mobile.instances.status.connectedRelay";
  status?: string;
  inactive?: boolean;
  locale?: "ar";
};

export const mobileConnectionHeartbeatStates: readonly HeartbeatState[] = [
  { id: "mobile-connection-heartbeat-pending", width: 360, direction: "ltr", latency: undefined, statusKey: "mobile.instances.status.connectedDirect" },
  { id: "mobile-connection-heartbeat-answered", width: 360, direction: "ltr", latency: 42, statusKey: "mobile.instances.status.connectedRelay" },
  { id: "mobile-connection-heartbeat-unanswered", width: 360, direction: "ltr", latency: null, statusKey: "mobile.instances.status.connectedDirect" },
  { id: "mobile-connection-heartbeat-narrow", width: 240, direction: "ltr", latency: 42, statusKey: "mobile.instances.status.connectedDirect" },
  { id: "mobile-connection-heartbeat-rtl", width: 360, direction: "rtl", latency: 42, status: "متصل · مرحّل خاص للشبكة المحلية للمكتب" },
  { id: "mobile-connection-heartbeat-without-status", width: 260, direction: "ltr", latency: 7 },
];

export const isolatedHeartbeatStates: readonly HeartbeatState[] = [
  { id: "mobile-connection-heartbeat-inactive", width: 360, direction: "ltr", latency: undefined, inactive: true, statusKey: "mobile.instances.status.connectedDirect" },
  { id: "mobile-connection-heartbeat-arabic", width: 240, direction: "rtl", latency: 128, locale: "ar", statusKey: "mobile.instances.status.connectedRelay" },
];

export const heartbeatLifecycleId = "mobile-connection-heartbeat-lifecycle";

export function heartbeatStatesFor(unit: string | null | undefined): readonly HeartbeatState[] {
  const match = [...mobileConnectionHeartbeatStates, ...isolatedHeartbeatStates].find((state) => state.id === unit);
  return match ? [match] : mobileConnectionHeartbeatStates;
}
