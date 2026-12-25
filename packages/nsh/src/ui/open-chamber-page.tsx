import { View } from "nsh";

import type { OpenChamberSection } from "@/components/sections/openchamber/types";

import { AppLinkSecuritySettings } from "./app-link-security-settings";
import { ChatSettings } from "./chat-settings";
import { DefaultsSettings, SessionContextSettings } from "./defaults-settings";
import { DesktopAppSettings, DesktopQuickAccessSettings } from "./desktop-app-settings";
import { DesktopNetworkSettings } from "./desktop-network-settings";
import { EnvironmentVariablesSettings } from "./environment-variables-settings";
import { FinishedWorktreesSettings } from "./finished-worktrees-settings";
import { GeneralConnectionAndPrivacySettings, GeneralFilesAndTerminalSettings, GeneralInterfaceSettings } from "./general-workspace-settings";
import { GitSettings } from "./git-settings";
import { IsolatedSpacesSettings } from "./isolated-spaces-settings";
import { KeyboardShortcutsSettings } from "./keyboard-shortcuts-settings";
import { LaterPart, LaterParts } from "./later-part";
import { liveProps } from "./live-props";
import { MobileAppSettings } from "./mobile-app-settings";
import { NotificationSettings } from "./notification-settings";
import { OpenChamberToolsSettings } from "./open-chamber-tools-settings";
import { OpenChamberVisualSettings } from "./open-chamber-visual-settings";
import { OpenCodeCliSettings } from "./open-code-cli-settings";
import { OutboundProxySettings } from "./outbound-proxy-settings";
import { PasskeySettings } from "./passkey-settings";
import { SessionCostSettings } from "./session-cost-settings";
import { SessionRetentionSettings } from "./session-retention-settings";
import { SessionWorkSettings } from "./session-work-settings";
import { SettingsPageLayout } from "./settings-page-layout";
import { SettingsAnchorGate } from "./settings-section";
import { TunnelSettings } from "./tunnel-settings";
import { VoiceSettings } from "./voice-settings";
import { t } from "../lib/i18n";

export type OpenChamberChildSettings = {
  desktopApp?: Parameters<typeof DesktopAppSettings>[0];
  mobileApp?: Parameters<typeof MobileAppSettings>[0];
  tools?: Parameters<typeof OpenChamberToolsSettings>[0];
  desktopNetwork?: Parameters<typeof DesktopNetworkSettings>[0];
  passkey?: Parameters<typeof PasskeySettings>[0];
  interface?: Parameters<typeof GeneralInterfaceSettings>[0];
  quickAccess?: Parameters<typeof DesktopQuickAccessSettings>[0];
  cli?: Parameters<typeof OpenCodeCliSettings>[0];
  outboundProxy?: Parameters<typeof OutboundProxySettings>[0];
  environment?: Parameters<typeof EnvironmentVariablesSettings>[0];
  filesAndTerminal?: Parameters<typeof GeneralFilesAndTerminalSettings>[0];
  appLinkSecurity?: Parameters<typeof AppLinkSecuritySettings>[0];
  connectionAndPrivacy?: Parameters<typeof GeneralConnectionAndPrivacySettings>[0];
  visual?: Parameters<typeof OpenChamberVisualSettings>[0];
  chat?: Parameters<typeof ChatSettings>[0];
  defaults?: Parameters<typeof DefaultsSettings>[0];
  sessionWork?: Parameters<typeof SessionWorkSettings>[0];
  sessionCost?: Parameters<typeof SessionCostSettings>[0];
  sessionRetention?: Parameters<typeof SessionRetentionSettings>[0];
  sessionContext?: Parameters<typeof SessionContextSettings>[0];
  shortcuts?: Parameters<typeof KeyboardShortcutsSettings>[0];
  git?: Parameters<typeof GitSettings>[0];
  notifications?: Parameters<typeof NotificationSettings>[0];
  voice?: Parameters<typeof VoiceSettings>[0];
  tunnel?: Parameters<typeof TunnelSettings>[0];
  spaces?: Parameters<typeof IsolatedSpacesSettings>[0];
};

export type OpenChamberSettingsSurface = "web" | "vscode" | "native-mobile" | "desktop-local" | "desktop-remote";
export type OpenChamberPageProps = {
  section: OpenChamberSection;
  surface?: OpenChamberSettingsSurface;
  runtimeEndpointEpoch?: number;
  childSettings?: OpenChamberChildSettings;
  testID?: string;
};

const TITLES = {
  general: "settings.page.general.title",
  visual: "settings.page.appearance.title",
  chat: "settings.page.chat.title",
  sessions: "settings.page.sessions.title",
  shortcuts: "settings.page.shortcuts.title",
  git: "settings.page.git.title",
  github: "settings.page.git.title",
  notifications: "settings.page.notifications.title",
  voice: "settings.page.voice.title",
  tunnel: "settings.page.tunnel.title",
  spaces: "settings.openchamber.spaces.title",
} as const;

const VISUAL_FIRST = ["theme", "windowControlsPosition", "pwaInstallName", "pwaOrientation", "mobileKeyboardMode", "timeFormat"] as const;
const VISUAL_LAST = ["fontSize", "terminalFontSize", "editorFontSize", "spacing", "scrollbars", "inputBarOffset", "animatedActivityIndicators"] as const;

const lacks = (held: { has: () => boolean } | undefined) => held?.has() === false;

function General(props: { surface: OpenChamberSettingsSurface; epoch: number; childSettings?: OpenChamberChildSettings }) {
  return () => {
    const vscode = props.surface === "vscode";
    const local = props.surface === "desktop-local";
    const desktop = local || props.surface === "desktop-remote";
    return <LaterParts page="general">
      {desktop ? <DesktopAppSettings {...liveProps(() => props.childSettings?.desktopApp ?? {})} /> : null}
      <MobileAppSettings {...liveProps(() => props.childSettings?.mobileApp ?? {})} />
      <LaterPart id="tools" when={!vscode}><OpenChamberToolsSettings {...liveProps(() => props.childSettings?.tools ?? {})} /></LaterPart>
      <LaterPart id="network" when={local}><DesktopNetworkSettings {...liveProps(() => props.childSettings?.desktopNetwork ?? {})} /></LaterPart>
      <LaterPart id="passkey" when={props.surface === "web"} atOnce><PasskeySettings {...liveProps(() => props.childSettings?.passkey ?? {})} /></LaterPart>
      <LaterPart id="interface"><GeneralInterfaceSettings {...liveProps(() => props.childSettings?.interface ?? {})} /></LaterPart>
      <LaterPart id="quick" when={local}><DesktopQuickAccessSettings {...liveProps(() => props.childSettings?.quickAccess ?? {})} /></LaterPart>
      <LaterPart id="cli" when={!vscode} atOnce={lacks(props.childSettings?.cli?.heldSettings)}><OpenCodeCliSettings {...liveProps(() => props.childSettings?.cli ?? {})} /></LaterPart>
      <LaterPart id="proxy"><SettingsAnchorGate id="general.outbound-proxy"><Each of={[props.epoch]}>{() => <OutboundProxySettings {...liveProps(() => props.childSettings?.outboundProxy ?? {})} />}</Each></SettingsAnchorGate></LaterPart>
      <LaterPart id="environment" when={!vscode} atOnce={lacks(props.childSettings?.environment?.held)}><Each of={[props.epoch]}>{() => <EnvironmentVariablesSettings {...liveProps(() => props.childSettings?.environment ?? {})} />}</Each></LaterPart>
      <LaterPart id="files" atOnce={lacks(props.childSettings?.filesAndTerminal?.heldShells)}><GeneralFilesAndTerminalSettings {...liveProps(() => props.childSettings?.filesAndTerminal ?? {})} /></LaterPart>
      <LaterPart id="links"><AppLinkSecuritySettings {...liveProps(() => props.childSettings?.appLinkSecurity ?? {})} /></LaterPart>
      <LaterPart id="privacy"><GeneralConnectionAndPrivacySettings {...liveProps(() => props.childSettings?.connectionAndPrivacy ?? {})} /></LaterPart>
    </LaterParts>;
  };
}

export function OpenChamberPage(props: OpenChamberPageProps) {
  return () => {
    const surface = props.surface ?? "web";
    const vscode = surface === "vscode";
    const epoch = props.runtimeEndpointEpoch ?? 0;
    const section = props.section;
    const content = () => {
      switch (section) {
        case "general": return <General surface={surface} epoch={epoch} childSettings={props.childSettings} />;
        case "visual": return <OpenChamberVisualSettings {...liveProps(() => props.childSettings?.visual ?? {})} visibleSettings={vscode ? [...VISUAL_FIRST, ...VISUAL_LAST] : [...VISUAL_FIRST, "weekStart", ...VISUAL_LAST]} />;
        case "chat": return <ChatSettings {...liveProps(() => props.childSettings?.chat ?? {})} />;
        case "sessions": return <LaterParts page="sessions">
          <LaterPart id="defaults"><Each of={[`defaults-${epoch}`]}>{() => <DefaultsSettings {...liveProps(() => props.childSettings?.defaults ?? {})} />}</Each></LaterPart>
          <LaterPart id="work"><SessionWorkSettings {...liveProps(() => props.childSettings?.sessionWork ?? {})} /></LaterPart>
          <LaterPart id="cost"><SessionCostSettings {...liveProps(() => props.childSettings?.sessionCost ?? {})} /></LaterPart>
          <LaterPart id="retention"><SessionRetentionSettings {...liveProps(() => props.childSettings?.sessionRetention ?? {})} /></LaterPart>
          <LaterPart id="worktrees" when={!vscode}><FinishedWorktreesSettings /></LaterPart>
          <LaterPart id="context" atOnce={lacks(props.childSettings?.sessionContext?.compaction?.held) || lacks(props.childSettings?.sessionContext?.warming?.held)}><Each of={[`context-${epoch}`]}>{() => <SessionContextSettings {...liveProps(() => props.childSettings?.sessionContext ?? {})} />}</Each></LaterPart>
        </LaterParts>;
        case "shortcuts": return <KeyboardShortcutsSettings testID={props.testID ? `${props.testID}-shortcuts` : undefined} {...props.childSettings?.shortcuts} />;
        case "git": return <GitSettings {...liveProps(() => props.childSettings?.git ?? {})} />;
        case "notifications": return <NotificationSettings {...liveProps(() => props.childSettings?.notifications ?? {})} />;
        case "voice": return vscode ? null : <VoiceSettings {...liveProps(() => props.childSettings?.voice ?? {})} />;
        case "tunnel": return vscode ? null : <TunnelSettings {...liveProps(() => props.childSettings?.tunnel ?? {})} />;
        case "spaces": return vscode ? null : <IsolatedSpacesSettings {...liveProps(() => props.childSettings?.spaces ?? {})} />;
        default: return null;
      }
    };
    return <View testID={props.testID} class="h-full min-h-0 w-full"><SettingsPageLayout title={t(TITLES[section])} namedBySidebar showSaveStatus>{content()}</SettingsPageLayout></View>;
  };
}
