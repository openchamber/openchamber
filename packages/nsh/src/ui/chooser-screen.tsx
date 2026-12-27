import { cleanup, Clipboard, platform as host, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";
import type { desktopHostsGet, desktopHostsSet } from "@/lib/desktopHosts";
import { loadDesktopSettings, updateDesktopSettings } from "@/lib/persistence";

import { openUrl } from "../host/open-url";
import { Button } from "./button";
import { waitingBlink } from "./clock";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { OpenChamberLogo } from "./openchamber-logo/openchamber-logo";
import { RemoteConnectionForm } from "./remote-connection-form";
import { ScrollableOverlay } from "./scrollable-overlay";
import { t } from "../lib/i18n";

const INSTALL_COMMAND = "curl -fsSL https://opencode.ai/v2/install | bash";
const WINDOWS_INSTALL_COMMAND = "npm install -g @opencode/cli";
const DOCS_URL = "https://opencode.ai/download";
const POLL_INTERVAL_MS = 2500;
const COPIED_MS = 2000;
const APPLY_SETTLE_MS = 1000;

type DesktopHostsConfig = Awaited<ReturnType<typeof desktopHostsGet>>;
type DesktopHostsConfigInput = Parameters<typeof desktopHostsSet>[0];

export type OnboardingPlatform = "macos" | "linux" | "windows" | "unknown";

export type ChooserScreenProps = {
  onCliAvailable?: () => void;
  localAvailable?: boolean;
  isDesktopApp?: boolean;
  platform?: OnboardingPlatform;
  checkCliAvailability?: () => Promise<boolean>;
  reloadConfig?: () => Promise<void>;
  desktopHostsGet?: () => Promise<DesktopHostsConfig>;
  desktopHostsSet?: (config: DesktopHostsConfigInput) => Promise<void>;
  requestFileAccess?: () => Promise<{ success: boolean; path?: string }>;
  restartDesktopApp?: () => Promise<boolean>;
  pinnedBinary?: string | null;
  testID?: string;
};

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

const hostPlatform = (): OnboardingPlatform => {
  switch (host.os) {
    case "macos":
    case "ios":
      return "macos";
    case "windows":
      return "windows";
    case "linux":
    case "android":
      return "linux";
    default:
      return "unknown";
  }
};

function InstallCommand(props: { windows: boolean; onCopy: () => void; copyTitle: string; testID?: string }) {
  return (
    <View class="w-full flex-row items-center justify-between gap-3">
      <ScrollableOverlay outerClass="min-w-0 flex-1 pr-0" fillContainer={false} disableHorizontal={false}>
        <Text testID={part(props.testID, "command")} class="whitespace-nowrap text-start">
          {props.windows ? (
            <Text class="text-syntax-keyword">{WINDOWS_INSTALL_COMMAND}</Text>
          ) : (
            <>
              <Text class="text-syntax-keyword">curl</Text>
              <Text class="text-muted-foreground"> -fsSL </Text>
              <Text class="text-syntax-string">https://opencode.ai/v2/install</Text>
              <Text class="text-muted-foreground"> | </Text>
              <Text class="text-syntax-keyword">bash</Text>
            </>
          )}
        </Text>
      </ScrollableOverlay>
      <View
        testID={part(props.testID, "copy")}
        role="button"
        accessibilityLabel={props.copyTitle}
        tooltip={<Text>{props.copyTitle}</Text>}
        onPress={props.onCopy}
        class="shrink-0 flex-row items-center text-muted-foreground transition-colors hover:text-foreground"
      >
        <Icon name="file-copy" class="h-4 w-4" />
      </View>
    </View>
  );
}

function WatchingDot() {
  const dim = waitingBlink(() => true);
  return <View class={cx("absolute inset-0 rounded-full bg-primary-base", dim() && "opacity-40")} />;
}

function Disclosure(props: { title: string; open: boolean; onToggle: () => void; class?: string; testID?: string; children: JSX.Element }) {
  return (
    <View testID={props.testID} class={props.class}>
      <View
        testID={part(props.testID, "summary")}
        role="button"
        accessibilityState={{ expanded: props.open }}
        onPress={props.onToggle}
        class="group flex-row items-center justify-between py-3 text-[14px] leading-[20px] text-muted-foreground transition-colors hover:text-foreground"
      >
        <Text>{props.title}</Text>
        <Icon name="arrow-down-s" class={cx("h-4 w-4 transition-transform", props.open && "rotate-180")} />
      </View>
      {props.open ? props.children : null}
    </View>
  );
}

function ListItem(props: { marker: string; markerClass: string; text: string; testID?: string }) {
  return (
    <View testID={props.testID} class="flex-row">
      <Text class={cx("shrink-0 text-end", props.markerClass)}>{props.marker}</Text>
      <Text class="min-w-0 flex-1">{props.text}</Text>
    </View>
  );
}

export function ChooserScreen(props: ChooserScreenProps) {
  const localAvailable = () => props.localAvailable ?? true;
  const isDesktopApp = () => props.isDesktopApp === true;
  const platform = () => props.platform ?? hostPlatform();
  const copied = signal(false);
  const isApplyingPath = signal(false);
  const isManualChecking = signal(false);
  const opencodeBinary = signal("");
  const pinnedBinary = () => props.pinnedBinary ?? null;
  const activeTab = signal<"local" | "remote">(untracked(localAvailable) ? "local" : "remote");
  const advancedOpen = signal(false);
  const troubleOpen = signal(false);
  let disposed = false;
  cleanup(() => {
    disposed = true;
  });

  void loadDesktopSettings()
    .then((data) => {
      const value = data?.opencodeBinary ?? "";
      if (!disposed && value) opencodeBinary.set(value);
    })
    .catch(() => undefined);

  const checkCliAvailability = async () => {
    try {
      return (await props.checkCliAvailability?.()) === true;
    } catch {
      return false;
    }
  };

  const persistFirstChoice = async (choice: "local" | "remote") => {
    if (!isDesktopApp() || !props.desktopHostsGet || !props.desktopHostsSet) return;
    const config = await props.desktopHostsGet();
    const next: DesktopHostsConfigInput = { ...config, initialHostChoiceCompleted: true };
    if (choice === "local") next.defaultHostId = "local";
    await props.desktopHostsSet(next);
  };

  const announceAvailable = async () => {
    if (isDesktopApp()) await persistFirstChoice("local");
    props.onCliAvailable?.();
  };

  let pollTimer: number | undefined;
  const stopPolling = () => {
    if (pollTimer !== undefined) clearTimeout(pollTimer);
    pollTimer = undefined;
  };
  const tick = async () => {
    pollTimer = undefined;
    if (disposed || !localAvailable() || activeTab() !== "local") return;
    const announced = await checkCliAvailability()
      .then(async (available) => {
        if (!available || disposed) return false;
        await announceAvailable();
        return true;
      })
      .catch(() => false);
    if (announced) return;
    if (!disposed && localAvailable() && activeTab() === "local") pollTimer = setTimeout(() => void tick(), POLL_INTERVAL_MS);
  };
  const startPolling = () => {
    stopPolling();
    if (localAvailable() && activeTab() === "local") pollTimer = setTimeout(() => void tick(), POLL_INTERVAL_MS);
  };
  startPolling();
  cleanup(stopPolling);

  const selectTab = (tab: "local" | "remote") => {
    if (activeTab() === tab) return;
    activeTab.set(tab);
    startPolling();
  };

  const manualCheck = async () => {
    isManualChecking.set(true);
    try {
      if (await checkCliAvailability()) await announceAvailable();
    } finally {
      if (!disposed) isManualChecking.set(false);
    }
  };

  const browse = async () => {
    if (!isDesktopApp() || !props.requestFileAccess) return;
    try {
      const selected = await props.requestFileAccess();
      const path = selected.path?.trim();
      if (selected.success && path) opencodeBinary.set(path);
    } catch {
      return;
    }
  };

  const applyPath = async () => {
    isApplyingPath.set(true);
    try {
      await updateDesktopSettings({ opencodeBinary: opencodeBinary().trim() });
      if (isDesktopApp()) {
        await persistFirstChoice("local");
        await props.restartDesktopApp?.();
        return;
      }
      await props.reloadConfig?.();
    } finally {
      setTimeout(() => {
        if (!disposed) isApplyingPath.set(false);
      }, APPLY_SETTLE_MS);
    }
  };

  const copy = async () => {
    const result = await Clipboard.writeText(platform() === "windows" ? WINDOWS_INSTALL_COMMAND : INSTALL_COMMAND);
    if (result === "failed" || disposed) return;
    copied.set(true);
    setTimeout(() => {
      if (!disposed) copied.set(false);
    }, COPIED_MS);
  };

  const binaryPlaceholder = () =>
    platform() === "windows"
      ? "C:\\Users\\you\\AppData\\Roaming\\npm\\opencode.cmd"
      : platform() === "linux"
        ? "/home/you/.opencode/bin/opencode"
        : "/Users/you/.opencode/bin/opencode";

  const showLocal = () => localAvailable() && (!isDesktopApp() || activeTab() === "local");

  const tab = (value: "local" | "remote", label: string) => (
    <View
      testID={part(props.testID, `tab-${value}`)}
      role="tab"
      accessibilityState={{ selected: activeTab() === value }}
      onPress={() => selectTab(value)}
      class={cx(
        "flex-1 items-center rounded-md px-3 py-1.5 text-[14px] leading-[20px] transition-colors",
        activeTab() === value ? "bg-interactive-selection text-interactive-selection-foreground" : "text-muted-foreground transition-colors hover:text-foreground",
      )}
    >
      <Text>{label}</Text>
    </View>
  );

  return (
    <ScrollableOverlay outerClass="h-full bg-transparent" class="p-8" contentClass="min-h-full items-center justify-center" disableHorizontal>
      <View testID={props.testID} class="w-full max-w-md">
        <View class="items-center">
          <OpenChamberLogo testID={part(props.testID, "logo")} width={48} height={48} />
          <Text testID={part(props.testID, "title")} role="header" class="mt-6 text-center text-[20px] leading-[28px] font-semibold tracking-tight text-foreground">
            {t("onboarding.chooser.title")}
          </Text>
          <Text testID={part(props.testID, "description")} class="mt-2 text-center text-[14px] leading-[20px] text-muted-foreground">
            {t("onboarding.chooser.description")}
          </Text>
        </View>

        {isDesktopApp() && localAvailable() ? (
          <View desktop={{ windowDrag: false }} testID={part(props.testID, "tabs")} role="tablist" class="mt-7 flex-row gap-1 rounded-lg border border-border p-1">
            {tab("local", t("onboarding.chooser.tabs.localInstall"))}
            {tab("remote", t("onboarding.chooser.tabs.connectRemote"))}
          </View>
        ) : null}

        {isDesktopApp() && activeTab() === "remote" ? (
          <View desktop={{ windowDrag: false }} testID={part(props.testID, "remote")} class="mt-6">
            <RemoteConnectionForm
              onBack={() => {
                if (localAvailable()) selectTab("local");
              }}
              showBackButton={false}
              showInstancePicker={!localAvailable()}
              onSwitchToLocal={localAvailable() ? () => selectTab("local") : undefined}
            />
          </View>
        ) : null}

        {showLocal() ? (
          <View testID={part(props.testID, "local")} class="mt-6">
            {platform() === "windows" ? (
              <View testID={part(props.testID, "windows")} class="mb-4 rounded-lg border border-border p-4">
                <Text class="text-[14px] leading-[20px] text-foreground">{t("onboarding.localSetup.windows.title")}</Text>
                <View class="mt-2 gap-1 text-[14px] leading-[20px] text-muted-foreground">
                  <ListItem marker="1. " markerClass="w-5" text={t("onboarding.localSetup.windows.stepRunInstallInWsl")} />
                  <ListItem marker="2. " markerClass="w-5" text={t("onboarding.localSetup.windows.stepSetBinaryPath")} />
                </View>
              </View>
            ) : null}

            <Text testID={part(props.testID, "intro")} class="text-center text-[14px] leading-[22.75px] text-muted-foreground">
              {t("onboarding.localSetup.intro")}
            </Text>

            <View
              testID={part(props.testID, "install")}
              desktop={{ windowDrag: false }}
              class="mt-3 rounded-lg border border-border bg-background/60 px-4 py-3 font-mono text-[14px] leading-[20px]"
            >
              {copied() ? (
                <View testID={part(props.testID, "copied")} class="flex-row items-center gap-2 text-status-success">
                  <Icon name="check" class="h-4 w-4" />
                  <Text>{t("onboarding.common.status.copiedToClipboard")}</Text>
                </View>
              ) : (
                <InstallCommand
                  testID={props.testID}
                  windows={platform() === "windows"}
                  onCopy={() => void copy()}
                  copyTitle={t("onboarding.common.copyToClipboard")}
                />
              )}
            </View>

            <View desktop={{ windowDrag: false }} testID={part(props.testID, "status")} accessibilityLiveRegion="polite" class="mt-3 flex-row items-center gap-2.5 px-1">
              <View accessibilityElementsHidden class="relative h-2 w-2 shrink-0">
                <WatchingDot />
              </View>
              <Text class="min-w-0 flex-1 text-[12px] leading-[16px] text-muted-foreground">
                <Text class="text-foreground">{t("onboarding.localSetup.status.watching")}</Text>
                {" · "}
                {t("onboarding.localSetup.status.autoContinue")}
              </Text>
              <View
                testID={part(props.testID, "check-now")}
                role="button"
                disabled={isManualChecking()}
                accessibilityState={{ disabled: isManualChecking() }}
                onPress={() => void manualCheck()}
                class="shrink-0 text-[12px] leading-[16px] text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
              >
                <Text>{isManualChecking() ? t("onboarding.localSetup.actions.checking") : t("onboarding.localSetup.actions.checkNow")}</Text>
              </View>
            </View>

            <View class="mt-6 border-y border-edge">
              <Disclosure
                testID={part(props.testID, "advanced")}
                class="border-b border-edge"
                title={t("onboarding.localSetup.advanced.title")}
                open={advancedOpen()}
                onToggle={() => advancedOpen.set(!advancedOpen())}
              >
                <View class="gap-2 pb-4">
                  <View class="flex-row gap-2">
                    <Input
                      testID={part(props.testID, "binary")}
                      value={pinnedBinary() ?? opencodeBinary()}
                      onChange={(next) => opencodeBinary.set(next)}
                      placeholder={binaryPlaceholder()}
                      disabled={isApplyingPath() || pinnedBinary() !== null}
                      class="flex-1"
                      inputClass="font-mono text-[12px]"
                    />
                    {pinnedBinary() === null ? (
                      <>
                        <Button
                          testID={part(props.testID, "browse")}
                          variant="secondary"
                          size="sm"
                          onPress={() => void browse()}
                          disabled={isApplyingPath() || !isDesktopApp()}
                          label={t("onboarding.localSetup.actions.browse")}
                        />
                        <Button
                          testID={part(props.testID, "apply")}
                          size="sm"
                          onPress={() => void applyPath()}
                          disabled={isApplyingPath() || !opencodeBinary().trim()}
                          label={t("onboarding.localSetup.actions.apply")}
                        />
                      </>
                    ) : null}
                  </View>
                  <Text testID={part(props.testID, "binary-helper")} class="text-[12px] leading-[16px] text-muted-foreground">
                    {t(pinnedBinary() === null ? "onboarding.localSetup.helper.saveAndReload" : "onboarding.localSetup.helper.pinnedByAdministrator")}
                  </Text>
                </View>
              </Disclosure>
              <Disclosure
                testID={part(props.testID, "trouble")}
                title={t("onboarding.localSetup.troubleshoot.title")}
                open={troubleOpen()}
                onToggle={() => troubleOpen.set(!troubleOpen())}
              >
                <View class="gap-1.5 pb-4 text-[12px] leading-[16px] text-muted-foreground">
                  {platform() === "windows" ? (
                    <ListItem marker="• " markerClass="w-4" text={t("onboarding.localSetup.windows.hintDetectionFailed")} />
                  ) : (
                    <>
                      <ListItem marker="• " markerClass="w-4" text={t("onboarding.localSetup.hint.ensurePath")} />
                      <ListItem marker="• " markerClass="w-4" text={t("onboarding.localSetup.hint.setEnv")} />
                      <ListItem marker="• " markerClass="w-4" text={t("onboarding.localSetup.hint.missingRuntime")} />
                    </>
                  )}
                </View>
              </Disclosure>
            </View>

            <View class="mt-5 items-center pb-0.5 pt-1.5">
              <View
                testID={part(props.testID, "docs")}
                role="link"
                onPress={() => void openUrl(DOCS_URL)}
                class="flex-row items-center gap-1 text-[12px] leading-[16px] text-muted-foreground transition-colors hover:text-foreground"
              >
                <Text>{platform() === "windows" ? t("onboarding.localSetup.docs.windows") : t("onboarding.localSetup.docs.default")}</Text>
                <Icon name="external-link" class="h-3 w-3" />
              </View>
            </View>
          </View>
        ) : null}
      </View>
    </ScrollableOverlay>
  );
}
