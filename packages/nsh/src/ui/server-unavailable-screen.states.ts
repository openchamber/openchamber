import type { ServerUnavailability } from "@/lib/serverAvailability";

export type ServerUnavailableState = {
  id: string;
  unavailable: ServerUnavailability | null;
  warm?: boolean;
  warmOnly?: boolean;
  host?: boolean;
  checking?: boolean;
  native?: boolean;
  remoteDesktop?: boolean;
  localDesktop?: boolean;
  vsCode?: boolean;
  reprobe?: boolean;
  width?: number;
  direction?: "rtl";
  locale?: "ar" | "uk";
};

export const serverUnavailableStates: readonly ServerUnavailableState[] = [
  { id: "server", unavailable: "server" },
  { id: "opencode", unavailable: "opencode" },
  { id: "local-desktop", unavailable: "server", localDesktop: true },
  { id: "remote-desktop", unavailable: "server", remoteDesktop: true },
  { id: "vscode", unavailable: "server", vsCode: true },
  { id: "native", unavailable: "server", native: true, width: 360 },
  { id: "native-opencode", unavailable: "opencode", native: true, width: 360 },
  { id: "checking", unavailable: "server", checking: true },
  { id: "hidden", unavailable: "server", warmOnly: true },
  { id: "available", unavailable: null },
  { id: "warm", unavailable: "server", warm: true, host: true, reprobe: true },
  { id: "warm-fallback", unavailable: "server", warm: true },
  { id: "warm-opencode", unavailable: "opencode", warm: true, host: true },
  { id: "warm-remote", unavailable: "server", warm: true, host: true, remoteDesktop: true },
  { id: "warm-checking", unavailable: "server", warm: true, host: true, checking: true },
  { id: "warm-checking-reprobe", unavailable: "server", warm: true, host: true, checking: true, reprobe: true },
  { id: "narrow", unavailable: "server", width: 330, locale: "uk" },
  { id: "rtl", unavailable: "opencode", width: 380, locale: "ar", direction: "rtl" },
];

export function serverUnavailableState(id: string): ServerUnavailableState {
  return serverUnavailableStates.find((state) => state.id === id) ?? serverUnavailableStates[0];
}
