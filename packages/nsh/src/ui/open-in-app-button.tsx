import { Clipboard, Text, View, cleanup, computed, effect, keymap, platform, signal } from "nsh";

import type { SshEditorOpenResult } from "@/lib/desktopSsh";
import type { OpenInAppOption } from "@/stores/useOpenInAppsStore";
import { t } from "../lib/i18n";
import { waitingBlink } from "./clock";
import { ContextMenu, ContextMenuItem, ContextMenuSeparator } from "./context-menu";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { icons } from "./icons";
import { toast } from "./toast";
import { TooltipContent, TooltipView } from "./tooltip";

export type OpenInAppButtonProps = {
  directory: string;
  buttonClassName: string;
  isDesktopLocal?: boolean;
  isDesktopSsh?: boolean;
  foreignDisk?: boolean;
  availableApps?: readonly OpenInAppOption[];
  selectedAppId?: string;
  defaultAppId?: string;
  sshAppIds?: ReadonlySet<string>;
  isCacheStale?: boolean;
  isScanning?: boolean;
  initialize?: () => void;
  loadInstalledApps?: (force?: boolean) => Promise<void>;
  selectApp?: (appId: string) => Promise<void>;
  openDesktopProjectInApp?: (directory: string, appId: string, appName: string) => Promise<boolean>;
  openDesktopPath?: (directory: string, appName: string) => Promise<boolean>;
  openDesktopProjectInAppOverSsh?: (directory: string, appId: string) => Promise<SshEditorOpenResult>;
  copyTextToClipboard?: (text: string) => Promise<{ ok: boolean }>;
  menuOpen?: boolean;
  onMenuOpenChange?: (open: boolean) => void;
  testID?: string;
};

const DEFAULT_APP_ID = "finder";
const SSH_APP_IDS = new Set(["vscode", "vscode-insiders", "zed"]);
const PLATFORM_BROWSER: OpenInAppOption = platform.os === "windows"
  ? { id: DEFAULT_APP_ID, label: "Explorer", appName: "File Explorer", icon: "folder" }
  : platform.os === "linux"
    ? { id: DEFAULT_APP_ID, label: "File Manager", appName: "File Manager", icon: "folder" }
    : { id: DEFAULT_APP_ID, label: "Finder", appName: "Finder", icon: "finder" };
const INITIAL_APPS: readonly OpenInAppOption[] = [
  PLATFORM_BROWSER,
  { id: "terminal", label: "Terminal", appName: "Terminal", icon: "terminal-box" },
];

function isNativeIcon(name: OpenInAppOption["icon"]): name is IconName {
  return Object.hasOwn(icons, name);
}

function reportSshOpen(app: OpenInAppOption, result: SshEditorOpenResult) {
  if (result.opened) return;
  const params = { app: app.label };
  switch (result.reason) {
    case "launch-failed":
      toast.error(t("openInApp.toast.sshOpenFailed", params));
      return;
    case "instance-changed":
      toast.error(t("openInApp.toast.sshInstanceChanged", params));
      return;
    case "settings-mismatch":
      toast.error(t("openInApp.toast.sshSettingsMismatch", { ...params, settings: result.settings.join(", ") }));
      return;
    case "unresolved":
      toast.error(t("openInApp.toast.sshUnresolved", params));
      return;
    case "unsupported":
      toast.error(t("openInApp.toast.sshUnsupported", params));
  }
}

function MenuRow(props: {
  testID?: string;
  label: string;
  icon: IconName;
  selected?: boolean;
  onSelect: () => void;
}) {
  return (
    <ContextMenuItem
      testID={props.testID}
      accessibilityLabel={props.label}
      onSelect={props.onSelect}
    >
      <Icon name={props.icon} class="size-3.5 text-muted-foreground" />
      <Text class="min-w-0 shrink text-[13.5px] leading-[20px] text-surface-elevated-foreground">{props.label}</Text>
      {() => props.selected ? <Icon name="check" class="ms-auto size-3.5 text-primary" /> : null}
    </ContextMenuItem>
  );
}

export function OpenInAppButton(props: OpenInAppButtonProps) {
  effect(() => { props.initialize?.(); });

  const isSsh = () => !props.isDesktopLocal && props.isDesktopSsh === true;
  const apps = computed(() => {
    const available = props.availableApps ?? INITIAL_APPS;
    if (!isSsh()) return available;
    const allowed = props.sshAppIds ?? SSH_APP_IDS;
    return available.filter((app) => allowed.has(app.id));
  });
  const selected = computed(() => {
    const defaultId = props.defaultAppId ?? DEFAULT_APP_ID;
    return apps().find((app) => app.id === props.selectedAppId)
      ?? apps().find((app) => app.id === defaultId)
      ?? apps()[0];
  });
  const visible = computed(() => Boolean((props.isDesktopLocal || isSsh()) && props.directory && !props.foreignDisk && selected()));
  const blink = waitingBlink(() => visible() && props.isScanning === true);
  const ownMenuOpen = signal(false);
  const menuOpen = () => props.menuOpen ?? ownMenuOpen();
  const setMenuOpen = (next: boolean) => {
    if (props.menuOpen === undefined) ownMenuOpen.set(next);
    props.onMenuOpenChange?.(next);
  };
  const partID = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const label = () => t("openInApp.actions.openInAria", { app: selected()?.label ?? "" });
  let unbind: (() => void) | undefined;
  const unbindContextKey = () => {
    unbind?.();
    unbind = undefined;
  };
  cleanup(unbindContextKey);
  effect(() => {
    if (visible()) return;
    ownMenuOpen.set(false);
    unbindContextKey();
  });

  const open = async (app: OpenInAppOption) => {
    const directory = props.directory;
    if (isSsh()) {
      const launch = props.openDesktopProjectInAppOverSsh;
      const result: SshEditorOpenResult = launch
        ? await launch(directory, app.id)
        : { opened: false, reason: "unsupported", settings: [] };
      reportSshOpen(app, result);
      return;
    }
    const fallback = props.openDesktopPath;
    const opened = await props.openDesktopProjectInApp?.(directory, app.id, app.appName);
    if (!opened) await fallback?.(directory, app.appName);
  };
  const choose = (app: OpenInAppOption) => {
    void Promise.all([open(app), props.selectApp?.(app.id)]);
  };
  const copyPath = async () => {
    const text = props.directory;
    const copy = props.copyTextToClipboard;
    const ok = copy ? (await copy(text)).ok : (await Clipboard.writeText(text)) !== "failed";
    if (ok) toast.success(t("openInApp.toast.pathCopied"));
  };

  return () => visible() ? (
    <ContextMenu
      open={menuOpen()}
      onOpenChange={setMenuOpen}
      triggerClass="self-start"
      popupClass="w-56 max-h-[70vh]"
      trigger={
        <TooltipView
          testID={props.testID}
          role="button"
          accessibilityLabel={label()}
          class={`flex-row ${props.buttonClassName} ${blink() ? "opacity-40 motion-reduce:opacity-100" : ""}`}
          onPress={() => {
            const app = selected();
            if (visible() && app) void open(app);
          }}
          onFocus={() => {
            unbindContextKey();
            unbind = keymap.bind("shift+f10", () => setMenuOpen(true), { forFocus: true });
          }}
          onBlur={unbindContextKey}
          tooltip={
            <TooltipContent testID={partID("tooltip")} side="bottom" disabled={menuOpen()}>
              {label()}
            </TooltipContent>
          }
        >
          {() => {
            const icon = selected()?.icon;
            return icon && isNativeIcon(icon) ? <Icon name={icon} class="size-4" /> : null;
          }}
        </TooltipView>
      }
    >
      <MenuRow
        testID={partID("copy")}
        label={t("openInApp.actions.copyPath")}
        icon="file-copy"
        onSelect={() => void copyPath()}
      />
      <ContextMenuSeparator testID={partID("separator")} />
      {apps().map((app) => (
        <MenuRow
          testID={partID(`app-${app.id}`)}
          label={app.label}
          icon={isNativeIcon(app.icon) ? app.icon : "folder"}
          selected={selected()?.id === app.id}
          onSelect={() => choose(app)}
        />
      ))}
      {props.isCacheStale ? (
        <MenuRow
          testID={partID("refresh")}
          label={t("openInApp.actions.refreshApps")}
          icon="refresh"
          onSelect={() => void props.loadInstalledApps?.(true)}
        />
      ) : null}
    </ContextMenu>
  ) : null;
}
