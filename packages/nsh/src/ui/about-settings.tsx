import { cleanup, Clipboard, computed, effect, signal, Text, untracked, View } from "nsh";
import type { Signal } from "nsh";

import { dict } from "@/lib/i18n/messages/en";
import type { OpenCodeUpgradeStatus } from "@/components/update/openCodeUpgrade";
import type { UpdateInfo } from "@/lib/desktop";
import { captureRuntimeInstance } from "@/lib/runtime-switch";
import { parseCanaryVersion } from "@/lib/updateChannel";
import type { UpdateChannel } from "@/lib/updateChannel";

import { openUrl } from "../host/open-url";
import { AboutLogo } from "./about-logo/about-logo";
import { AboutReleaseNotes } from "./about-release-notes";
import type { AboutReleaseNotesProps } from "./about-release-notes";
import { AboutUpdateBanners } from "./about-update-banners";
import { Button } from "./button";
import { DesktopAutoUpdateRow } from "./desktop-auto-update-row";
import { Icon } from "./icon";
import { InstanceServiceUrls } from "./instance-service-urls";
import type { InstanceServiceUrlsProps } from "./instance-service-urls";
import { ScrollableOverlay } from "./scrollable-overlay";
import { SettingsChipGroup, SettingsFieldRow, SettingsSection, SETTINGS_BRAND_TITLE_CLASS } from "./settings-section";
import { Spinner } from "./spinner";
import { toast } from "./toast";
import { LiveUpdateDialog } from "./update-dialog/live";
import type { UpdateDialogProps } from "./update-dialog";
import { currentIntlLocale, t, translate } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { DateTimeFormat, NumberFormat } from "../lib/i18n/intl";

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const MUTED = `${META} text-muted-foreground`;
const LINKS = [
  { id: "github", name: "GitHub", icon: "github-fill", url: "https://github.com/openchamber/openchamber" },
  { id: "discord", name: "Discord", icon: "discord-fill", url: "https://discord.gg/ZYRSdnwwKA" },
  { id: "x", name: "@openchamber_dev", icon: "twitter-xfill", url: "https://x.com/openchamber_dev" },
] as const;

export type AboutUpdate = {
  info: UpdateInfo | null;
  checking: boolean;
  available: boolean;
  error: string | null;
  check: () => void | Promise<void>;
};

type DialogState = Omit<UpdateDialogProps, "open" | "onOpenChange" | "t" | "locale" | "info" | "error" | "onOpenExternal" | "onCopyCommand"> & {
  webError?: string | null;
  onClosed?: () => void;
};
type OpenCodePhase = { kind: "idle" | "upgrading" } | { kind: "installed"; version: string | null } | { kind: "failed"; error: string };
export type AboutCodeUpgrade = {
  status: OpenCodeUpgradeStatus | null;
  phase: OpenCodePhase;
  refresh: () => void | Promise<void>;
  upgrade: () => void | Promise<void>;
  reload: () => Promise<void>;
};

export type AboutSettingsProps = {
  initialUpdateDialogOpen?: boolean;
  isMobile?: boolean;
  nativePlatform?: "android" | "ios";
  isDesktopRemote?: boolean;
  openChamberVersion?: string | null;
  instanceServiceUrls?: InstanceServiceUrlsProps["info"];
  fetchReleaseNotes?: AboutReleaseNotesProps["fetchReleaseNotes"];
  desktopAppVersion?: string | null;
  nativeAppVersion?: string | null;
  update?: AboutUpdate;
  connectedServerUpdate?: AboutUpdate;
  dialog?: DialogState;
  remoteDialog?: DialogState;
  updateChannel?: UpdateChannel | null;
  saveUpdateChannel?: (channel: UpdateChannel) => Promise<boolean>;
  openCode?: AboutCodeUpgrade;
  onOpenExternal?: (url: string) => void;
  onCopyCommand?: (command: string) => Promise<boolean>;
  testID?: string;
};

const noop = () => undefined;
const IDLE: AboutUpdate = { info: null, checking: false, available: false, error: null, check: noop };
const isMessage = (key: string): key is I18nKey => Object.hasOwn(dict, key);
const dialogText = (key: string, values?: Record<string, string | number>) => isMessage(key) ? translate(key, values) : key;

function describeVersion(version: string, beside?: string | null) {
  const build = parseCanaryVersion(version);
  if (!build) return version;
  const other = parseCanaryVersion(beside);
  const locale = currentIntlLocale();
  const day = new DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" }).format(build.builtOn);
  const numbered = other && other.builtOn.getTime() === build.builtOn.getTime() && other.build !== build.build;
  const date = numbered && build.build !== null ? `${day} #${new NumberFormat(locale, { useGrouping: false }).format(build.build)}` : day;
  return t("settings.openchamber.about.canaryVersion", { version: build.release, date });
}

const needsNewerCode = (info?: UpdateInfo | null) => info?.installBlocked === "opencode-version";
const blocked = (info?: UpdateInfo | null) => Boolean(info?.installBlocked) && !needsNewerCode(info);

export function AboutSettings(props: AboutSettingsProps) {
  const updateOpen = signal(untracked(() => props.initialUpdateDialogOpen ?? false));
  const remoteOpen = signal(false);
  const checking = signal(false);
  const copied = signal(false);
  const optimisticChannel = signal<UpdateChannel | null>(null);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(copyTimer));
  const part = (id: string) => props.testID ? `${props.testID}-${id}` : undefined;
  const native = () => props.nativePlatform !== undefined;
  const android = () => props.nativePlatform === "android";
  const local = () => props.update ?? IDLE;
  const server = () => props.connectedServerUpdate ?? IDLE;
  const update = () => native() ? server() : local();
  const remote = () => props.isDesktopRemote ? server() : null;
  const channel = () => props.updateChannel ? optimisticChannel() ?? props.updateChannel : null;
  const external = (url: string) => { if (props.onOpenExternal) props.onOpenExternal(url); else void openUrl(url); };
  const copy = async (command: string) => props.onCopyCommand ? props.onCopyCommand(command) : await Clipboard.writeText(command) !== "failed";

  effect(() => {
    if (props.isDesktopRemote) void untracked(() => server().check());
  });

  effect(() => {
    const next = update();
    if (next.checking) { checking.set(true); return; }
    if (!checking() || (android() && local().checking)) return;
    const remoteUpdate = remote();
    const appOffered = android() && props.dialog?.runtimeType === "mobile" && local().available && Boolean(local().info?.downloadUrl);
    const timer = setTimeout(() => {
      checking.set(false);
      if (!next.available && !next.error && !remoteUpdate?.checking && !remoteUpdate?.available) {
        toast.success(t(appOffered ? "settings.openchamber.about.toast.serverLatestAppUpdate" : native() ? "settings.openchamber.about.toast.serverLatestVersion" : "settings.openchamber.about.toast.latestVersion"));
      }
    }, 800);
    return () => clearTimeout(timer);
  });

  const checkAll = () => {
    void update().check();
    if (props.isDesktopRemote) void server().check();
    if (android()) void local().check();
    void props.openCode?.refresh();
  };
  const chooseChannel = async (next: UpdateChannel) => {
    if (channel() === next || optimisticChannel() || !props.saveUpdateChannel) return;
    const current = captureRuntimeInstance();
    optimisticChannel.set(next);
    const saved = await props.saveUpdateChannel(next).catch(() => false);
    optimisticChannel.set(null);
    if (!current()) return;
    if (!saved) {
      toast.error(t("settings.openchamber.about.toast.updateChannelNotSaved"));
      return;
    }
    void update().check();
  };
  const copyManual = async (command: string) => {
    if (!await copy(command)) return;
    copied.set(true);
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => copied.set(false), 2000);
  };
  const note = (text: string, className = MUTED) => <Text class={className}>{text}</Text>;
  const manualNotice = (info: UpdateInfo | null) => {
    if (!info?.installBlocked) return null;
    const version = describeVersion(info.version ?? "");
    switch (info.installBlocked) {
      case "opencode-version": return note(t("updateDialog.openCodeTooOld", { version, required: info.requiredOpenCodeVersion ?? "", current: info.openCodeVersion ?? "" }), `${META} text-status-warning`);
      case "desktop-host": return note(t("updateDialog.desktopHostInstall", { version: info.version ?? "" }));
      case "manual-install": return note(t("settings.openchamber.about.manualInstallUpdate", { version }));
      case "service-manager": {
        const command = info.updateCommand || "openchamber update";
        return (
          <View class="gap-2">
            {note(t("settings.openchamber.about.serviceManagerUpdate", { version }))}
            <View class="flex-row items-center gap-2 rounded-[6px] bg-tile-inset p-1 ps-3">
              <ScrollableOverlay outerClass="min-w-0 flex-1" fillContainer={false}>
                <Text class="whitespace-nowrap font-mono text-[14px] text-foreground">{command}</Text>
              </ScrollableOverlay>
              <Button testID={part("copy-command")} variant="ghost" size="icon" onPress={() => void copyManual(command)} accessibilityLabel={t(copied() ? "updateDialog.actions.copied" : "updateDialog.actions.copyCommand")}>
                <Icon name={copied() ? "check" : "clipboard"} class="size-4" />
              </Button>
            </View>
          </View>
        );
      }
    }
  };
  const codeUpdate = () => {
    const code = props.openCode;
    if (!code) return null;
    if (code.phase.kind === "installed") {
      const version = code.phase.version;
      const reload = () => void code.reload().then(() => {
        void update().check();
        if (props.isDesktopRemote) void server().check();
      });
      return {
        note: note(version ? t("settings.openchamber.about.openCode.installedVersion", { version }) : t("settings.openchamber.about.openCode.installed")),
        action: <Button testID={part("reload-code")} size="sm" variant="outline" onPress={reload} label={t("opencodeUpdate.toast.actions.reload")} />,
      };
    }
    const version = code.status?.availableVersion;
    if (!version) return null;
    if (!code.status?.supported) return { note: note(t("settings.openchamber.about.openCode.manualUpdate", { version })), action: null };
    const busy = code.phase.kind === "upgrading";
    return {
      note: code.phase.kind === "failed" ? note(code.phase.error, `${META} text-status-error`) : null,
      action: <Button testID={part("update-code")} size="sm" variant="outline" disabled={busy} onPress={() => void code.upgrade()}>
        {busy ? <Spinner class="size-4" /> : <Icon name="download" class="size-4" />}
        <Text>{busy ? t("opencodeUpdate.toast.upgrading.title") : t("settings.openchamber.about.actions.updateOpenCodeToVersion", { version })}</Text>
      </Button>,
    };
  };

  const links = (mobile: boolean, xOnly = false) => LINKS.filter(({ id }) => !mobile || (id === "x") === xOnly).map((link) => (
    <View testID={part(link.id)} role="link" accessibilityLabel={link.name} onPress={() => external(link.url)} class={`flex-row items-center gap-1.5 text-muted-foreground transition-colors hover:text-foreground ${mobile ? "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]" : META}`}>
      <Icon name={link.icon} class={mobile ? "size-5" : "size-4"} />
      <Text>{link.name}</Text>
    </View>
  ));

  const renderReleaseNotes = (installed: string | null | undefined, offered: string | null | undefined, owner: "app" | "server" | "installed") => {
    if (!installed) return null;
    const leavesCanary = Boolean(offered && parseCanaryVersion(installed) && !parseCanaryVersion(offered));
    return <AboutReleaseNotes version={offered || installed} since={offered && !leavesCanary ? installed : null} owner={owner} describeVersion={describeVersion} fetchReleaseNotes={props.fetchReleaseNotes} />;
  };

  const dialogState = (dialog: () => DialogState | undefined, info: () => AboutUpdate, open: Signal<boolean>, runtimeType: () => UpdateDialogProps["runtimeType"]) => (): UpdateDialogProps => {
    const state = dialog();
    return {
      ...state, t: dialogText, locale: currentIntlLocale(), open: open(), info: info().info, error: info().error || state?.webError, runtimeType: runtimeType(),
      onOpenChange: (next) => { open.set(next); if (!next) dialog()?.onClosed?.(); },
      onDownload: state?.onDownload ?? noop, onRestart: state?.onRestart ?? noop, onOpenExternal: external, onCopyCommand: copy,
    };
  };
  const hasRemote = computed(() => remote() !== null);
  const mobile = computed(() => props.isMobile ?? false);
  const hasChannel = computed(() => channel() !== null && props.saveUpdateChannel !== undefined);
  const view = computed(() => {
    const current = update();
    const remoteUpdate = remote();
    const isChecking = current.checking || checking();
    const remoteOffer = remoteUpdate?.available === true && !remoteUpdate.checking;
    const offered = current.available ? current.info?.version : null;
    const nativeVersion = props.nativeAppVersion;
    return {
      current,
      remoteUpdate,
      isChecking,
      remoteOffer,
      offered,
      nativeVersion,
      offer: !isChecking && current.available && !blocked(current.info),
      remoteAction: remoteOffer && !blocked(remoteUpdate.info),
      appDownload: android() && props.dialog?.runtimeType === "mobile" && local().available ? local().info?.downloadUrl : null,
      installed: props.isDesktopRemote ? props.desktopAppVersion || local().info?.currentVersion : props.openChamberVersion || current.info?.currentVersion,
      currentVersion: describeVersion(props.openChamberVersion || current.info?.currentVersion || "unknown", offered),
      appVersion: describeVersion(props.desktopAppVersion || local().info?.currentVersion || "unknown", offered),
      serverVersion: props.openChamberVersion || remoteUpdate?.info?.currentVersion || "unknown",
      codeVersion: props.openCode?.status?.currentVersion || t("settings.openchamber.about.state.unknown"),
      apkVersion: describeVersion(local().info?.version ?? "", nativeVersion),
    };
  });
  const currentNotice = () => view().current.available ? manualNotice(view().current.info) : null;
  const remoteNotice = () => view().remoteOffer ? manualNotice(view().remoteUpdate?.info ?? null) : null;
  const errors = () => [view().current.error, view().remoteUpdate?.error].filter(Boolean).map((error) => note(error ?? "", `${META} rounded-[8px] bg-status-error-background px-3 py-2 text-status-error`));
  const channelLabel = () => t("settings.openchamber.about.field.updateChannel");
  const channelControl = () => (
    <SettingsChipGroup testID={part("channel")} value={channel() ?? "stable"} onChange={(next: UpdateChannel) => void chooseChannel(next)} accessibilityLabel={channelLabel()} class="flex-nowrap" options={[
      { value: "stable", label: t("settings.openchamber.about.option.updateChannel.stable") },
      { value: "canary", label: t("settings.openchamber.about.option.updateChannel.canary"), selectedClass: "bg-brand-canary text-brand-canary-foreground hover:bg-brand-canary hover:text-brand-canary-foreground" },
    ]} />
  );
  const checkButton = () => {
    const { isChecking } = view();
    const label = t(mobile() && isChecking ? "settings.openchamber.about.state.checking" : mobile() && native() && !android() ? "settings.openchamber.about.actions.checkServerForUpdates" : "settings.openchamber.about.actions.checkForUpdates");
    return <Button testID={part("check")} size="sm" variant={mobile() ? "outline" : "ghost"} disabled={isChecking} onPress={checkAll}>
      {mobile() && isChecking ? <Spinner class="size-4" /> : <Icon name="refresh" class="size-4" />}<Text>{label}</Text>
    </Button>;
  };
  const releaseNotes = () => <>
    {android() ? renderReleaseNotes(local().info?.currentVersion, local().available ? local().info?.version : null, "app") : null}
    {renderReleaseNotes(view().installed, view().offered, android() ? "server" : "installed")}
  </>;
  const applicationLabel = (info: UpdateInfo | null) => t(info?.packageManager === "electron" ? "settings.openchamber.about.actions.updateDesktopToVersion" : "settings.openchamber.about.actions.updateServerToVersion", { version: describeVersion(info?.version ?? "", info?.currentVersion) });

  const phoneVersions = () => {
    const { currentVersion, appVersion, serverVersion, codeVersion, nativeVersion } = view();
    if (native()) return <>
      <Text>{t("settings.openchamber.about.native.serverOpenChamberVersion", { version: currentVersion })}</Text>
      <Text>{t("settings.openchamber.about.native.serverOpenCodeVersion", { version: codeVersion })}</Text>
      {nativeVersion ? <Text>{t("settings.openchamber.about.native.appVersion", { version: nativeVersion })}</Text> : null}
    </>;
    return props.isDesktopRemote ? <>
      <Text>{t("aboutDialog.appVersionLabel", { version: appVersion })}</Text>
      <Text>{t("settings.openchamber.about.native.serverOpenChamberVersion", { version: serverVersion })}</Text>
      <Text>{t("settings.openchamber.about.native.serverOpenCodeVersion", { version: codeVersion })}</Text>
    </> : <>
      <Text>{t("aboutDialog.openChamberVersionLabel", { version: currentVersion })}</Text>
      <Text>{t("aboutDialog.openCodeVersionLabel", { version: codeVersion })}</Text>
    </>;
  };
  const phoneUpdates = () => {
    const { current, remoteUpdate, offer, remoteAction, appDownload, apkVersion } = view();
    const remoteText = remoteNotice();
    const code = codeUpdate();
    return <>
      <View class="flex-row justify-center">
        {!current.available && !current.error ? checkButton() : null}
        {offer ? <Button testID={part("update")} size="sm" variant="default" disabled={needsNewerCode(current.info)} onPress={() => updateOpen.set(true)}>
          <Icon name="download" class="size-4" />
          <Text>{native() ? applicationLabel(current.info) : t(props.isDesktopRemote ? "settings.openchamber.about.actions.updateAppToVersion" : "settings.openchamber.about.actions.updateOpenChamberToVersion", { version: describeVersion(current.info?.version ?? "", current.info?.currentVersion) })}</Text>
        </Button> : null}
      </View>
      {appDownload ? <View class="items-center"><Button size="sm" variant="outline" onPress={() => external(appDownload)}>
        <Icon name="download" class="size-4" /><Text>{t("settings.openchamber.about.actions.downloadAppVersion", { version: apkVersion })}</Text>
      </Button></View> : null}
      {currentNotice()}
      {remoteAction || remoteText ? <View class="items-center gap-2">
        {remoteAction ? <Button size="sm" variant="outline" onPress={() => remoteOpen.set(true)} disabled={needsNewerCode(remoteUpdate?.info)}>
          <Icon name="download" class="size-4" /><Text>{applicationLabel(remoteUpdate?.info ?? null)}</Text>
        </Button> : null}
        {remoteText}
      </View> : null}
      {code ? <View class="items-center gap-2">{code.note}{code.action}</View> : null}
      {errors()}
    </>;
  };
  const phone = () => (
    <View testID={props.testID} class="w-full gap-6 pb-2">
      <View class="items-center">
        <AboutLogo size={72} />
        <Text role="header" accessibilityLevel={2} class={`mt-4 ${SETTINGS_BRAND_TITLE_CLASS}`}>OpenChamber</Text>
        <View class="mt-2 items-center gap-1 text-muted-foreground">{phoneVersions}</View>
        <InstanceServiceUrls info={props.instanceServiceUrls} openExternalUrl={external} />
      </View>
      {() => hasChannel() ? <View class="flex-row justify-center">{channelControl()}</View> : null}
      {phoneUpdates}
      <View class="items-center gap-3"><View class="flex-row gap-5">{links(true)}</View>{links(true, true)}</View>
      <Text class="text-center text-muted-foreground">{t("aboutDialog.footerNote")}</Text>
      {releaseNotes}
    </View>
  );

  const valueRow = { alignEnd: false, controlClass: "min-h-8 flex-wrap content-center" };
  const value = (version: string) => note(version, `${MUTED} font-mono`);
  const status = () => {
    const { isChecking, current } = view();
    return isChecking || (!current.available && !current.error) ? <>
      <Text accessibilityElementsHidden class={`${META} text-muted-foreground/60`}>·</Text>
      {isChecking ? <Spinner class="size-4" /> : null}
      {note(t(isChecking ? "settings.openchamber.about.state.checking" : "settings.openchamber.about.state.upToDate"))}
    </> : null;
  };
  const banners = () => {
    const { current, remoteUpdate, offer, remoteAction, appDownload, apkVersion } = view();
    return <AboutUpdateBanners describeVersion={describeVersion}
      main={offer ? { info: current.info, owner: props.isDesktopRemote ? "app" : native() ? "server" : "openchamber", onUpdate: () => updateOpen.set(true) } : null}
      remoteHost={remoteAction ? { info: remoteUpdate?.info ?? null, onUpdate: () => remoteOpen.set(true) } : null}
      appDownload={appDownload ? { version: apkVersion, url: appDownload } : null} />;
  };
  const versionRows = () => {
    const { currentVersion, appVersion, serverVersion, nativeVersion } = view();
    if (props.isDesktopRemote) return <>
      <SettingsFieldRow label={t("settings.openchamber.about.field.appVersion")} {...valueRow}>{value(appVersion)}{status()}</SettingsFieldRow>
      <SettingsFieldRow label={t("settings.openchamber.about.field.serverVersion")} {...valueRow}>{value(serverVersion)}</SettingsFieldRow>
    </>;
    return native() ? <>
      {nativeVersion ? <SettingsFieldRow label={t("settings.openchamber.about.field.appVersion")} {...valueRow}>{value(describeVersion(nativeVersion, local().info?.version))}</SettingsFieldRow> : null}
      <SettingsFieldRow label={t("settings.openchamber.about.field.serverVersion")} {...valueRow}>{value(currentVersion)}{status()}</SettingsFieldRow>
    </> : <SettingsFieldRow label={t("settings.openchamber.about.field.version")} {...valueRow}>{value(currentVersion)}{status()}</SettingsFieldRow>;
  };
  const notices = () => {
    const currentText = currentNotice();
    const remoteText = remoteNotice();
    const code = codeUpdate();
    const failed = errors();
    return currentText || remoteText || code?.note || failed.length ? <View class="gap-3">{currentText}{remoteText}{code?.note}{failed}</View> : null;
  };
  const desktop = () => (
    <View testID={props.testID} class="w-full">
      <SettingsSection>
        <View class="flex-row items-center gap-4"><AboutLogo size={48} /><View class="min-w-0 gap-1">
          <Text role="header" accessibilityLevel={2} class={SETTINGS_BRAND_TITLE_CLASS}>OpenChamber</Text>
          <View class="flex-row flex-wrap items-center gap-x-4 gap-y-1">{links(false)}</View>
        </View></View>
      </SettingsSection>
      <SettingsSection contentClass="gap-4">
        {banners}
        <View>
          {versionRows}
          <SettingsFieldRow label={channelLabel()} info={hasChannel() ? t("settings.openchamber.about.field.updateChannelHint") : undefined} {...valueRow}>
            {() => hasChannel() ? channelControl() : null}
            {checkButton}
          </SettingsFieldRow>
          <DesktopAutoUpdateRow enabled={props.dialog?.runtimeType === "desktop"} onEnabled={() => void update().check()} />
          <SettingsFieldRow label={t("settings.openchamber.about.field.openCodeVersion")} {...valueRow}>{() => <>{value(view().codeVersion)}{codeUpdate()?.action}</>}</SettingsFieldRow>
          <InstanceServiceUrls label={t("settings.openchamber.about.field.instanceUrls")} info={props.instanceServiceUrls} openExternalUrl={external} />
        </View>
        {notices}
      </SettingsSection>
      {releaseNotes}
    </View>
  );
  const page = () => mobile() ? phone() : desktop();
  return (
    <>
      {page}
      <LiveUpdateDialog state={dialogState(() => props.dialog, update, updateOpen, () => native() ? "web" : props.dialog?.runtimeType)} />
      {() => hasRemote() ? <LiveUpdateDialog state={dialogState(() => props.remoteDialog, server, remoteOpen, () => "web")} /> : null}
    </>
  );
}
