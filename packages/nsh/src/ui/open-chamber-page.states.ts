import type { OpenChamberSection } from "@/components/sections/openchamber/types";
import type { OpenChamberSettingsSurface } from "./open-chamber-page";

type State = { id: string; section: OpenChamberSection; surface: OpenChamberSettingsSurface; width: number; rtl: boolean; proxy: boolean };
const state = (section: OpenChamberSection, options: Partial<State> = {}): State => ({ id: `open-chamber-page-${section}`, section, surface: "web", width: 820, rtl: false, proxy: false, ...options });
export const openChamberPageStates = [
  state("git"), state("github"), state("general"), state("general", { id: "open-chamber-page-general-proxy", proxy: true }),
  state("general", { id: "open-chamber-page-general-desktop-local", surface: "desktop-local" }), state("general", { id: "open-chamber-page-general-desktop-remote", surface: "desktop-remote" }),
  state("general", { id: "open-chamber-page-general-capacitor", surface: "native-mobile", width: 390 }), state("general", { id: "open-chamber-page-general-vscode", surface: "vscode" }),
  state("visual"), state("visual", { id: "open-chamber-page-visual-vscode", surface: "vscode" }), state("chat"), state("sessions"),
  state("sessions", { id: "open-chamber-page-sessions-vscode", surface: "vscode" }), state("shortcuts"), state("notifications"), state("voice"),
  state("tunnel"), state("spaces"), state("voice", { id: "open-chamber-page-voice-vscode", surface: "vscode" }),
  state("tunnel", { id: "open-chamber-page-tunnel-vscode", surface: "vscode" }), state("spaces", { id: "open-chamber-page-spaces-vscode", surface: "vscode" }),
  state("git", { id: "open-chamber-page-narrow", width: 340 }), state("git", { id: "open-chamber-page-rtl", rtl: true }),
];
export const openChamberPageState = (name: string) => openChamberPageStates.find(({ id }) => id === name) ?? openChamberPageStates[0];

export function settingsAvailability(current: State) {
  const isDesktop = current.surface === "desktop-local" || current.surface === "desktop-remote";
  return { isDesktop, isVSCode: current.surface === "vscode", isWeb: !isDesktop && current.surface !== "vscode", isMobile: current.surface === "native-mobile",
    isDesktopLocalOrigin: current.surface === "desktop-local", isMac: false, isWindows: false, isLinux: true, routingAvailable: true, enterpriseMode: false,
    jevBlockedByEnterprise: false, accountsAvailable: false, outboundProxySupported: current.proxy };
}
