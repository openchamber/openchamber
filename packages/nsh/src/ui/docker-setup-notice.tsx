import { cleanup, Clipboard, computed, createMotion, effect, signal, Text, untracked, View } from "nsh";
import type { ClipboardCopyResult } from "@/lib/clipboard";
import type { DockerRemedy, DockerSetupAction, DockerSetupJob, SpacePlace } from "@/lib/spaces/spaces-api";

import { openUrl } from "../host/open-url";
import { currentIntlLocale, t } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { OverlayScroll } from "./overlay-scrollbar/overlay-scrollbar";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Spinner } from "./spinner";
import { TooltipContent } from "./tooltip";

type SetupResult = { job: DockerSetupJob | null } | { refusal: () => string };

export type DockerSetupNoticeProps = {
  place: SpacePlace;
  onRecheck: () => void;
  withCheck?: boolean;
  startDockerSetup?: (action: DockerSetupAction) => Promise<SetupResult>;
  readDockerSetupJob?: (signal: AbortSignal) => Promise<DockerSetupJob | null>;
  copyTextToClipboard?: (command: string) => Promise<Pick<ClipboardCopyResult, "ok">>;
  openExternalUrl?: (url: string) => void | Promise<boolean>;
  testID?: string;
};

type Remedy = {
  text: Extract<I18nKey, `spaces.setup.remedy.${string}`>;
  action?: { run: DockerSetupAction; label: Extract<I18nKey, `spaces.setup.action.${string}`> };
  link?: { url: string; label: Extract<I18nKey, `spaces.setup.action.${string}`> };
  command?: string;
};

const REMEDIES = {
  install_all: { text: "spaces.setup.remedy.installAll", action: { run: "install_all", label: "spaces.setup.action.install" } },
  install_cli: { text: "spaces.setup.remedy.installCli", action: { run: "install_cli", label: "spaces.setup.action.install" } },
  start_colima: { text: "spaces.setup.remedy.startColima", action: { run: "start_colima", label: "spaces.setup.action.startColima" } },
  start_desktop: { text: "spaces.setup.remedy.startDesktop", action: { run: "start_desktop", label: "spaces.setup.action.startDesktop" } },
  get_brew: { text: "spaces.setup.remedy.getBrew", link: { url: "https://brew.sh", label: "spaces.setup.action.openBrew" } },
  linux_install: { text: "spaces.setup.remedy.linuxInstall", link: { url: "https://docs.docker.com/engine/install/", label: "spaces.setup.action.openGuide" } },
  linux_start: { text: "spaces.setup.remedy.linuxStart", command: "sudo systemctl start docker" },
  permission: { text: "spaces.setup.remedy.permission", command: "sudo usermod -aG docker $USER" },
  windows_install: { text: "spaces.setup.remedy.windowsInstall", link: { url: "https://docs.docker.com/desktop/setup/install/windows-install/", label: "spaces.setup.action.openGuide" } },
  windows_start: { text: "spaces.setup.remedy.windowsStart" },
} satisfies Record<DockerRemedy, Remedy>;

const RUNNING_TEXT = {
  install_all: "spaces.setup.running.installAll",
  install_cli: "spaces.setup.running.installCli",
  start_colima: "spaces.setup.running.startColima",
  start_desktop: "spaces.setup.running.startDesktop",
} as const satisfies Record<DockerSetupAction, I18nKey>;

const FAILED_TEXT = {
  install_all: "spaces.setup.failed.install",
  install_cli: "spaces.setup.failed.install",
  start_colima: "spaces.setup.failed.startColima",
  start_desktop: "spaces.setup.failed.startDesktop",
} as const satisfies Record<DockerSetupAction, I18nKey>;

const MEMORY_TEXT = {
  colima: "spaces.setup.memory.colima",
  docker_desktop: "spaces.setup.memory.desktop",
  other: "spaces.setup.memory.other",
} as const;

const POLL_MS = 2_000;
const COPY_FEEDBACK_MS = 2_000;
const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const STATUS_ROW = `flex-row items-start gap-1.5 ${META}`;
const STATUS_ICON = "mt-[0.15625rem] size-3.5 shrink-0";
const CODE = "font-mono text-[12px] leading-[16px]";

function StartingIcon(props: { testID?: string }) {
  const spin = createMotion({ enter: "spin", duration: 1_000 });
  cleanup(() => spin.stop());
  return (
    <View style={spin.style} accessibilityElementsHidden class="size-3.5 shrink-0">
      <Icon testID={props.testID} name="loader-4" class="size-3.5" />
    </View>
  );
}

function CommandLine(props: {
  command: string;
  copy?: DockerSetupNoticeProps["copyTextToClipboard"];
  testID?: string;
}) {
  const copied = signal(false);
  let disposed = false;
  cleanup(() => { disposed = true; });
  effect(() => {
    if (!copied()) return;
    const timer = setTimeout(() => copied.set(false), COPY_FEEDBACK_MS);
    cleanup(() => clearTimeout(timer));
  });
  const copy = async () => {
    const ok = props.copy
      ? (await props.copy(props.command)).ok
      : (await Clipboard.writeText(props.command)) !== "failed";
    if (ok && !disposed) copied.set(true);
  };
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  return (
    <View testID={id("command")} class="w-full max-w-md flex-row items-center gap-1 rounded bg-muted/50 ps-2">
      <View selectable class="h-6 min-w-0 flex-1" style={{ direction: "ltr" }}>
        <ScrollableOverlay outerClass="pr-0" fillContainer={false}>
          <OverlayScroll axis="horizontal" class="h-6 w-full">
            <Text class={`self-start shrink-0 whitespace-nowrap py-1 text-foreground ${CODE}`}>{props.command}</Text>
          </OverlayScroll>
        </ScrollableOverlay>
      </View>
      <View class="shrink-0" tooltip={<TooltipContent delay={650}><Text>{t("spaces.setup.action.copy")}</Text></TooltipContent>}>
        <Button testID={id("copy")} variant="ghost" size="icon" class={FOCUS_FILL}
          accessibilityLabel={t("spaces.setup.action.copy")} onPress={() => void copy()}>
          <View accessibilityElementsHidden>
            <Icon testID={id(copied() ? "copied" : "copy-icon")} name={copied() ? "check" : "file-copy"} class="size-3.5" />
          </View>
        </Button>
      </View>
    </View>
  );
}

export function DockerSetupNotice(props: DockerSetupNoticeProps) {
  const setup = computed(() => props.place.setup);
  const initialJob = computed(() => setup()?.job ?? null);
  const job = signal(untracked(initialJob));
  const running = computed(() => job()?.running === true);
  const refusal = signal<(() => string) | null>(null);
  const starting = signal(false);
  const showOutput = signal(false);
  const remedy = computed<Remedy | null>(() => {
    const name = setup()?.remedy;
    return props.place.available || !name ? null : REMEDIES[name];
  });
  const memory = computed(() => {
    const info = setup()?.memory;
    return props.place.available && info?.low ? info : null;
  });
  const memoryText = computed(() => {
    const info = memory();
    if (!info) return null;
    const amount = new NumberFormat(currentIntlLocale(), { maximumFractionDigits: 1 }).format(info.bytes / 1024 ** 3);
    return t(MEMORY_TEXT[info.engine], { size: `${amount}\u00a0GB` });
  });
  const failure = computed(() => job()?.failure ?? null);
  const action = computed(() => remedy()?.action);
  const link = computed(() => remedy()?.link);
  const command = computed(() => remedy()?.command ?? (memory()?.engine === "colima" ? "colima stop && colima start --memory 6" : null));
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  let disposed = false;
  cleanup(() => { disposed = true; });
  effect(() => job.set(initialJob()));
  effect(() => {
    const readJob = props.readDockerSetupJob;
    if (!running()) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const finish = () => {
      job.set(null);
      props.onRecheck();
    };
    const schedule = () => {
      timer = setTimeout(async () => {
        let next: DockerSetupJob | null;
        try {
          next = (await readJob?.(controller.signal)) ?? null;
        } catch {
          next = null;
        }
        if (controller.signal.aborted) return;
        if (next === null) finish();
        else {
          job.set(next);
          if (next.running) schedule();
        }
      }, POLL_MS);
    };
    schedule();
    cleanup(() => {
      controller.abort();
      clearTimeout(timer);
    });
  });

  const start = async (run: DockerSetupAction) => {
    if (starting()) return;
    starting.set(true);
    refusal.set(null);
    showOutput.set(false);
    try {
      const result = (await props.startDockerSetup?.(run)) ?? { job: null };
      if (disposed) return;
      if ("refusal" in result) refusal.set(result.refusal);
      else job.set(result.job);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      if (!disposed) refusal.set(() => t("spaces.failure.unexpected", { message: error.message || "space_request_failed" }));
    } finally {
      if (!disposed) starting.set(false);
    }
  };

  const runningText = () => {
    const current = job();
    return current ? t(RUNNING_TEXT[current.action]) : "";
  };
  const failureText = () => {
    const current = job();
    return current ? t(FAILED_TEXT[current.action]) : "";
  };

  return (
    <If when={Boolean(setup() && (remedy() || memory() || job()))}>
      <If when={!running()} else={
        <View testID={props.testID} accessibilityLiveRegion="polite" accessibilityLabel={runningText()} class={`${STATUS_ROW} text-muted-foreground`}>
          <Spinner testID={id("spinner")} class={STATUS_ICON} />
          <Text class="min-w-0 flex-1">{runningText()}</Text>
        </View>
      }>
        <View testID={props.testID} class="gap-2">
          <If when={remedy()}>
            {(item) => (
              <View accessibilityLiveRegion="polite" accessibilityLabel={t(item().text)} class={`${STATUS_ROW} text-foreground`}>
                <View accessibilityElementsHidden><Icon name="information" class={`${STATUS_ICON} text-status-info`} /></View>
                <Text class="min-w-0 flex-1">{t(item().text)}</Text>
              </View>
            )}
          </If>
          <If when={memoryText()}>
            {(label) => (
              <View accessibilityLiveRegion="polite" accessibilityLabel={label()} class={`${STATUS_ROW} text-status-warning`}>
                <View accessibilityElementsHidden><Icon name="error-warning" class={STATUS_ICON} /></View>
                <Text class="min-w-0 flex-1">{label()}</Text>
              </View>
            )}
          </If>
          <If when={command()}>
            {(value) => <CommandLine testID={props.testID} command={value()} copy={props.copyTextToClipboard} />}
          </If>
          <If when={failure()}>
            {(current) => (
              <View testID={id("failure")} role="alert" accessibilityLiveRegion="assertive" class="gap-1">
                <Text class={`${META} text-status-error`}>{failureText()}</Text>
                <If when={current().output}>
                  <View class="h-6 items-start pt-[0.3125rem]">
                    <View
                      testID={id("details")}
                      role="button"
                      accessibilityLabel={t("spaces.setup.action.details")}
                      onPress={() => showOutput.set(!showOutput())}
                      class={`group self-start flex-row items-center ${META} text-muted-foreground hover:text-foreground ${FOCUS_FILL}`}
                    >
                      <Text class="group-hover:underline">{t("spaces.setup.action.details")}</Text>
                      <View class="ms-0.5" accessibilityElementsHidden>
                        <Icon name={showOutput() ? "arrow-down-s" : "arrow-right-s"} class="size-3.5" />
                      </View>
                    </View>
                  </View>
                  <If when={showOutput()}>
                    <View selectable style={{ direction: "ltr" }}>
                      <ScrollableOverlay frameTestID={id("output")} fillContainer={false} disableHorizontal class="max-h-40" outerClass="max-h-40 max-w-md rounded bg-muted/50">
                        <Text class={`${CODE} whitespace-pre-wrap break-words px-2 py-1 text-muted-foreground`}>{current().output}</Text>
                      </ScrollableOverlay>
                    </View>
                  </If>
                </If>
              </View>
            )}
          </If>
          <If when={refusal() !== null}>
            <Text testID={id("refusal")} role="alert" accessibilityLiveRegion="assertive" class={`${META} text-status-error`}>{refusal()?.()}</Text>
          </If>
          <If when={Boolean(action() || link() || props.withCheck)}>
            <View class="flex-row flex-wrap items-center gap-2">
              <If when={action()}>
                {(item) => (
                  <Button testID={id("start")} size="sm" variant="outline" disabled={starting()}
                    class={`focus-visible:bg-btn-outline-bg-hover ${starting() ? "px-2" : ""}`}
                    accessibilityLabel={t(item().label)} onPress={() => void start(item().run)}>
                    <If when={starting()}><StartingIcon testID={id("starting")} /></If>
                    <Text>{t(item().label)}</Text>
                  </Button>
                )}
              </If>
              <If when={link()}>
                {(item) => (
                  <Button testID={id("link")} size="sm" variant="outline" class="px-2 focus-visible:bg-btn-outline-bg-hover"
                    accessibilityLabel={t(item().label)}
                    onPress={() => void (props.openExternalUrl ?? openUrl)(item().url)}>
                    <Text>{t(item().label)}</Text>
                    <View accessibilityElementsHidden><Icon name="external-link" class="size-3.5" /></View>
                  </Button>
                )}
              </If>
              <If when={props.withCheck}>
                <Button testID={id("check")} size="sm" variant="ghost" class={`font-normal ${FOCUS_FILL}`}
                  label={t("spaces.setup.action.check")} onPress={props.onRecheck} />
              </If>
            </View>
          </If>
        </View>
      </If>
    </If>
  );
}
