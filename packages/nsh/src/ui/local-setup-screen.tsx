import { cleanup, Clipboard, platform, signal, Text, View } from "nsh";

import { loadDesktopSettings, updateDesktopSettings } from "@/lib/persistence";
import { openUrl } from "../host/open-url";
import { t } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { OverlayScroll } from "./overlay-scrollbar/overlay-scrollbar";
import { ScrollableOverlay } from "./scrollable-overlay";

type OnboardingPlatform = "macos" | "linux" | "windows" | "unknown";
type SetupStatus = { copied?: boolean; checking?: boolean; applying?: boolean; error?: string; showHint?: boolean };

export type LocalSetupScreenProps = {
  onBack: () => void;
  onCliAvailable?: () => void;
  isFromRecovery?: boolean;
  onSwitchToRemote?: () => void;
  platform?: OnboardingPlatform;
  isDesktopApp?: boolean;
  pinnedBinary?: string | null;
  loadBinaryPath?: () => Promise<string | null | undefined>;
  saveBinaryPath?: (path: string) => Promise<void>;
  requestFileAccess?: () => Promise<{ success: boolean; path?: string }>;
  restartDesktopApp?: () => Promise<void>;
  reloadConfiguration?: () => Promise<void>;
  checkCliAvailability?: () => Promise<boolean>;
  copyTextToClipboard?: (text: string) => Promise<boolean>;
  onOpenDocs?: (url: string) => void;
  status?: SetupStatus;
  testID?: string;
};

const DOWNLOAD_URL = "https://opencode.ai/download";
const INSTALL_URL = "https://opencode.ai/v2/install";
const INSTALL_COMMAND = `curl -fsSL ${INSTALL_URL} | bash`;
const WINDOWS_INSTALL_COMMAND = "npm install -g @opencode/cli";
const HINT_DELAY_MS = 30_000;
const COPY_DURATION_MS = 2_000;
const APPLY_COOLDOWN_MS = 1_000;
const SMALL = "text-[14px] leading-[20px]";
const EXTRA_SMALL = "text-[12px] leading-[16px]";
const ACTION = `flex-row items-center text-muted-foreground hover:text-foreground transition-colors ${FOCUS_FILL}`;
const WINDOWS_STEPS = [
  "onboarding.localSetup.windows.stepRunInstallInWsl",
  "onboarding.localSetup.windows.stepSetBinaryPath",
] as const;
const HINTS = [
  "onboarding.localSetup.hint.ensurePath",
  "onboarding.localSetup.hint.setEnv",
  "onboarding.localSetup.hint.missingRuntime",
] as const;

function defaultPlatform(): OnboardingPlatform {
  const os = platform.os;
  if (os === "android") return "linux";
  if (os === "ios") return "macos";
  return os === "macos" || os === "linux" || os === "windows" ? os : "unknown";
}

function binaryPlaceholder(os: OnboardingPlatform): string {
  if (os === "windows") return "C:\\Users\\you\\AppData\\Roaming\\npm\\opencode.cmd";
  if (os === "linux") return "/home/you/.opencode/bin/opencode";
  return "/Users/you/.opencode/bin/opencode";
}

function InstallCommand(props: { windows: boolean; onCopy: () => void; copyID?: string }) {
  const copyTitle = () => t("onboarding.common.copyToClipboard");
  return (
    <View class="flex-row items-center gap-3">
      <View class="min-w-0 flex-1" desktop={{ windowDrag: false }}>
        <ScrollableOverlay outerClass="pr-0" fillContainer={false}>
          <OverlayScroll axis="horizontal" class="h-5 w-full" contentClass="items-start">
            <Text class="whitespace-nowrap text-start" style={{ writingDirection: "ltr" }}>
              {props.windows ? (
                <Text class="text-syntax-keyword">{WINDOWS_INSTALL_COMMAND}</Text>
              ) : (
                <>
                  <Text class="text-syntax-keyword">curl</Text>
                  <Text class="text-muted-foreground"> -fsSL </Text>
                  <Text class="text-syntax-string">{INSTALL_URL}</Text>
                  <Text class="text-muted-foreground"> | </Text>
                  <Text class="text-syntax-keyword">bash</Text>
                </>
              )}
            </Text>
          </OverlayScroll>
        </ScrollableOverlay>
      </View>
      <View
        testID={props.copyID}
        role="button"
        class={`${ACTION} size-4 shrink-0 justify-center`}
        accessibilityLabel={copyTitle()}
        tooltip={<Text class={`${EXTRA_SMALL} rounded-md bg-popover px-2 py-1 text-popover-foreground`}>{copyTitle()}</Text>}
        onPress={props.onCopy}
      >
        <Icon name="file-copy" />
      </View>
    </View>
  );
}

export function LocalSetupScreen(props: LocalSetupScreenProps) {
  const copied = signal(false);
  const showHint = signal(false);
  const checking = signal(false);
  const applying = signal(false);
  const error = signal<string | null>(null);
  const binary = signal("");
  const os = () => props.platform ?? defaultPlatform();
  const windows = () => os() === "windows";
  const command = () => windows() ? WINDOWS_INSTALL_COMMAND : INSTALL_COMMAND;
  const pinned = () => props.pinnedBinary ?? null;
  const isChecking = () => props.status?.checking ?? checking();
  const isApplying = () => props.status?.applying ?? applying();
  const isCopied = () => props.status?.copied ?? copied();
  const checkError = () => props.status?.error ?? error();
  const docsLabel = () => t(windows() ? "onboarding.localSetup.docs.windows" : "onboarding.localSetup.docs.default");
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;

  let active = true;
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  let applyTimer: ReturnType<typeof setTimeout> | undefined;
  const hintTimer = setTimeout(() => showHint.set(true), HINT_DELAY_MS);
  cleanup(() => {
    active = false;
    clearTimeout(hintTimer);
    clearTimeout(copyTimer);
    clearTimeout(applyTimer);
  });

  const loadPath = props.loadBinaryPath ?? (async () => (await loadDesktopSettings())?.opencodeBinary);
  void loadPath().then((value) => {
    if (value && active) binary.set(value);
  }).catch(() => undefined);

  const browse = async () => {
    if (!props.isDesktopApp || pinned() !== null || isApplying()) return;
    try {
      const result = await props.requestFileAccess?.();
      const path = result?.path?.trim();
      if (active && pinned() === null && !isApplying() && result?.success && path) binary.set(path);
    } catch {
      return;
    }
  };

  const apply = async () => {
    if (pinned() !== null || isApplying() || applying()) return;
    const desktop = props.isDesktopApp;
    applying.set(true);
    try {
      const path = binary().trim();
      if (props.saveBinaryPath) await props.saveBinaryPath(path);
      else await updateDesktopSettings({ opencodeBinary: path });
      if (desktop) await props.restartDesktopApp?.();
      else await props.reloadConfiguration?.();
    } catch (cause) {
      console.error(cause);
    } finally {
      if (active) applyTimer = setTimeout(() => applying.set(false), APPLY_COOLDOWN_MS);
    }
  };

  const copy = async () => {
    try {
      const text = command();
      const ok = props.copyTextToClipboard
        ? await props.copyTextToClipboard(text)
        : (await Clipboard.writeText(text)) !== "failed";
      if (!active || !ok) return;
      copied.set(true);
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => copied.set(false), COPY_DURATION_MS);
    } catch (cause) {
      console.error(cause);
    }
  };

  const check = async () => {
    if (isChecking() || checking()) return;
    checking.set(true);
    error.set(null);
    try {
      const available = await props.checkCliAvailability?.().catch(() => false);
      if (!active) return;
      if (available) props.onCliAvailable?.();
      else error.set(t("onboarding.localSetup.errors.cliNotReady"));
    } catch (cause) {
      if (active) error.set(cause instanceof Error ? cause.message : t("onboarding.localSetup.errors.detectionFailed"));
    } finally {
      if (active) checking.set(false);
    }
  };

  return (
    <View testID={props.testID} class="relative h-full w-full items-center justify-center bg-transparent p-8 antialiased" desktop={{ windowDrag: props.isDesktopApp === true }}>
      <View class="w-full max-w-lg shrink-0 gap-4 text-center">
        <View class="flex-row items-center">
          <Button testID={part("back")} variant="ghost" onPress={() => props.onBack()} class="p-0 px-0 text-muted-foreground hover:text-foreground" label={t("onboarding.common.actions.back")} />
        </View>

        <View class="gap-4">
          <Text testID={part("title")} role="header" accessibilityLevel={1} class="text-[30px] leading-[36px] font-semibold tracking-tight text-foreground">
            {t("onboarding.localSetup.title")}
          </Text>
          <Text testID={part("description")} class="text-[16px] leading-[24px] text-muted-foreground">{t("onboarding.localSetup.description")}</Text>
        </View>

        {windows() ? (
          <View testID={part("windows")} class={`w-full max-w-2xl self-center rounded-[9px] border border-border bg-background/50 p-4 text-start ${SMALL}`}>
            <Text testID={part("windows-title")} class="text-foreground">{t("onboarding.localSetup.windows.title")}</Text>
            <View role="list" class="mt-2 gap-1 ps-5 text-muted-foreground">
              {WINDOWS_STEPS.map((key, index) => (
                <View testID={part(`windows-step-${index + 1}`)} class="relative">
                  <Text accessibilityElementsHidden class="absolute end-full me-1 whitespace-nowrap">{`${new NumberFormat("en").format(index + 1)}.`}</Text>
                  <Text>{t(key)}</Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        <View class="items-center">
          <View
            testID={part("command")}
            class={`rounded-[9px] border border-border bg-background/60 backdrop-blur-sm px-5 py-3 font-mono ${SMALL}`}
            style={{ width: isCopied() ? undefined : command().length * 8.43 + 70 }}
          >
            {isCopied() ? (
              <View testID={part("copied")} class="flex-row items-center justify-center gap-2 text-status-success">
                <Icon name="check" />
                <Text>{t("onboarding.common.status.copiedToClipboard")}</Text>
              </View>
            ) : (
              <InstallCommand windows={windows()} onCopy={copy} copyID={part("copy")} />
            )}
          </View>
        </View>

        <View class="h-6 items-center justify-center">
          <View
            testID={part("docs")}
            role="link"
            accessibilityLabel={docsLabel()}
            class={`${ACTION} ${SMALL} justify-center gap-1`}
            onPress={() => props.onOpenDocs ? props.onOpenDocs(DOWNLOAD_URL) : void openUrl(DOWNLOAD_URL)}
            captureKeys={["space"]}
          >
            <Text>{docsLabel()}</Text>
            <Icon name="external-link" class="size-3" />
          </View>
        </View>

        {checkError() ? (
          <View testID={part("error")} class={`w-full max-w-md self-center rounded-[9px] border border-destructive/50 bg-destructive/10 p-3 text-destructive ${SMALL}`}>
            <Text>{checkError()}</Text>
          </View>
        ) : null}

        <View class="items-center gap-3">
          <Button
            testID={part("check")}
            size="lg"
            class="w-full max-w-xs"
            onPress={check}
            disabled={isChecking()}
            label={t(isChecking() ? "onboarding.localSetup.actions.checking" : "onboarding.localSetup.actions.checkAndContinue")}
          />
          <Text testID={part("check-help")} class={`${EXTRA_SMALL} text-muted-foreground`}>{t("onboarding.localSetup.helper.checkAndContinue")}</Text>
        </View>

        <View class="w-full max-w-xl self-center gap-2 pt-4">
          <Text testID={part("path-caption")} class={`${SMALL} text-muted-foreground`}>{t("onboarding.localSetup.field.alreadyInstalled")}</Text>
          <View class="flex-row gap-2">
            <Input
              testID={part("path")}
              value={pinned() ?? binary()}
              placeholder={binaryPlaceholder(os())}
              disabled={isApplying() || pinned() !== null}
              onChange={(value) => binary.set(value)}
              class="min-w-0 flex-1"
              inputClass={`font-mono ${EXTRA_SMALL}`}
            />
            {pinned() === null ? (
              <>
                <Button testID={part("browse")} variant="secondary" onPress={browse} disabled={isApplying() || !props.isDesktopApp} label={t("onboarding.localSetup.actions.browse")} />
                <Button testID={part("apply")} onPress={apply} disabled={isApplying()} label={t("onboarding.localSetup.actions.apply")} />
              </>
            ) : null}
          </View>
          <Text testID={part("path-help")} class={`${EXTRA_SMALL} text-muted-foreground`}>
            {t(pinned() === null ? "onboarding.localSetup.helper.saveAndReload" : "onboarding.localSetup.helper.pinnedByAdministrator")}
          </Text>
        </View>

        {props.isFromRecovery && props.onSwitchToRemote ? (
          <View class="items-center gap-2 pt-4">
            <Text testID={part("remote-caption")} class={`${SMALL} text-muted-foreground`}>{t("onboarding.localSetup.remotePreference")}</Text>
            <Button testID={part("remote")} variant="link" onPress={() => props.onSwitchToRemote?.()} label={t("onboarding.localSetup.actions.connectRemoteServer")} />
          </View>
        ) : null}
      </View>

      {(props.status?.showHint ?? showHint()) ? (
        <View testID={part("hint")} class={`absolute inset-s-0 inset-e-0 bottom-8 gap-1 text-center text-muted-foreground ${SMALL}`}>
          {windows() ? <Text testID={part("hint-1")}>{t("onboarding.localSetup.windows.hintDetectionFailed")}</Text> : HINTS.map((key, index) => (
            <Text testID={part(`hint-${index + 1}`)}>{t(key)}</Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}
