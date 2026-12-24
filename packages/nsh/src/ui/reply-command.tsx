import { computed, effect, Scroll, signal, Text, untracked, View } from "nsh";
import type { JSX, ScrollRef } from "nsh";

import type { ReplyCommand } from "@/components/chat/markdown/useReplyCommand";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { openMobileWorkspace } from "@/lib/mobileWorkspaceTabs";
import type { ReplyCommandRun } from "@/lib/opencode/reply-command";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { HighlightedCode } from "./highlighted-code";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { rowTooltip } from "./row-tooltip";
import { Spinner } from "./spinner";
import { toast } from "./toast";

export type RenderedCommand = { button: JSX.Element; output: JSX.Element };

export type ReplyTerminalRequest = {
  directory: string;
  language: string;
  command: string;
  isCurrent: () => boolean;
};

export type ReplyCommandCodeProps = {
  reply: { sessionId: string; messageId: string };
  directory: string;
  language: string;
  source: string;
  children: (command: RenderedCommand) => JSX.Element;
  command?: ReplyCommand;
  terminalAvailable?: boolean;
  startTerminal?: (request: ReplyTerminalRequest) => Promise<string | null>;
  liveOutput?: string;
  renderOutput?: (raw: string) => string;
  testID?: string;
};

const IDLE_COMMAND: ReplyCommand = {
  run: null,
  starting: false,
  running: false,
  start: () => undefined,
  stop: () => undefined,
};

const NO_TERMINAL = async (): Promise<string | null> => null;

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

function ReplyCommandButton(props: { command: ReplyCommand; testID?: string }) {
  const label = () => t(props.command.running ? "markdownRenderer.code.actions.stopTitle" : "markdownRenderer.code.actions.runTitle");
  return (
    <View class="shrink-0" tooltip={rowTooltip(label(), { testID: part(props.testID, "tooltip") })}>
      <Button
        testID={props.testID}
        variant="ghost"
        size="xs"
        class="w-6 !p-1 max-[1025px]:pointer-coarse:w-9 max-[1025px]:pointer-coarse:h-9"
        disabled={props.command.starting}
        accessibilityLabel={label()}
        onPress={() => (props.command.running ? props.command.stop() : props.command.start())}
      >
        {props.command.starting ? <Spinner class="size-3.5" /> : <Icon name={props.command.running ? "stop" : "play"} class="size-3.5" />}
      </Button>
    </View>
  );
}

function ReplyTerminalButton(props: {
  directory: string;
  language: string;
  source: string;
  available: boolean;
  startTerminal?: (request: ReplyTerminalRequest) => Promise<string | null>;
  testID?: string;
}) {
  const starting = signal(false);
  let pending = false;

  const start = async () => {
    const { directory, language, source } = props;
    if (pending || !props.available || !directory.trim() || !source.trim()) return;
    pending = true;
    starting.set(true);
    const runtimeKey = getRuntimeKey();
    const isCurrent = () => runtimeKey === getRuntimeKey();
    const conversation = useSessionUIStore.getState().currentSessionId;
    try {
      const tabId = await (props.startTerminal ?? NO_TERMINAL)({ directory, language, command: source, isCurrent });
      if (tabId && useSessionUIStore.getState().currentSessionId === conversation && !openMobileWorkspace({ tab: "terminal" })) {
        useUIStore.getState().openContextPanelTab(directory, { mode: "terminal" });
      }
    } catch (error) {
      if (isCurrent()) {
        toast.error(t("terminalView.error.startSessionFailed"), {
          description: error instanceof Error && error.message ? error.message : undefined,
        });
      }
    } finally {
      pending = false;
      starting.set(false);
    }
  };

  return () => {
    if (!props.available) return null;
    const label = t("markdownRenderer.code.actions.runInTerminalTitle");
    return (
      <View class="shrink-0" tooltip={rowTooltip(label, { testID: part(props.testID, "tooltip") })}>
        <Button
          testID={props.testID}
          variant="ghost"
          size="xs"
          class="w-6 !p-1 max-[1025px]:pointer-coarse:w-9 max-[1025px]:pointer-coarse:h-9"
          disabled={starting()}
          accessibilityLabel={label}
          onPress={() => void start()}
        >
          {starting() ? <Spinner class="size-3.5" /> : <Icon name="terminal" class="size-3.5" />}
        </Button>
      </View>
    );
  };
}

type Outcome = { kind: "running" | "finished" | "stopped" } | { kind: "failed"; code: number };

const outcomeOf = ({ shell, completion }: ReplyCommandRun): Outcome => {
  if (shell.status === "running") return { kind: "running" };
  if (shell.status === "killed" || completion?.state === "cancelled") return { kind: "stopped" };
  const code = shell.exit ?? 0;
  return code === 0 ? { kind: "finished" } : { kind: "failed", code };
};

const TRANSPARENT = { backgroundColor: "transparent" };

const OUTCOME_LOOK = {
  running: { icon: null, class: "text-muted-foreground" },
  finished: { icon: "check", class: "text-status-success" },
  stopped: { icon: "stop", class: "text-muted-foreground" },
  failed: { icon: "error-warning", class: "text-status-error" },
} satisfies Record<Outcome["kind"], { icon: IconName | null; class: string }>;

const identity = (raw: string) => raw;

function ReplyCommandOutput(props: {
  run: ReplyCommandRun;
  liveOutput?: string;
  renderOutput?: (raw: string) => string;
  testID?: string;
}) {
  const outcome = computed(() => outcomeOf(props.run));
  const running = () => props.run.shell.status === "running";
  const output = computed(() => {
    const kind = outcome().kind;
    const raw = running() || kind === "stopped" ? props.liveOutput ?? "" : props.run.shell.output?.output ?? "";
    return (props.renderOutput ?? identity)(raw).trimEnd();
  });
  const look = () => OUTCOME_LOOK[outcome().kind];
  const label = () => {
    const current = outcome();
    return current.kind === "failed"
      ? t("markdownRenderer.code.run.failed", { code: current.code })
      : t(`markdownRenderer.code.run.${current.kind}`);
  };

  let scroller: ScrollRef | undefined;
  effect(() => {
    const text = output();
    const follow = running();
    untracked(() => {
      if (follow && text && scroller) scroller.scrollToEnd({ animated: false });
    });
  });

  return (
    <View testID={props.testID} class="border-t border-border/70">
      <View
        testID={part(props.testID, "status")}
        class={cx(
          "min-h-8 flex-row items-center gap-1.5 px-3 text-[12.5px] leading-[18px]",
          output() ? "border-b border-border/70" : undefined,
          look().class,
        )}
      >
        {() => {
          const icon = look().icon;
          return icon ? <Icon name={icon} class="size-3.5 shrink-0" /> : <Spinner class="size-3.5 shrink-0" />;
        }}
        <Text>{label()}</Text>
      </View>
      {() =>
        output() ? (
          <Scroll
            testID={part(props.testID, "scroller")}
            ref={(ref: ScrollRef) => {
              scroller = ref;
            }}
            class="max-h-80"
            contentClass="px-3 py-2.5 font-mono text-[12px] leading-[18px] text-foreground"
          >
            {running() ? (
              <Text class="whitespace-pre-wrap">{output()}</Text>
            ) : (
              <HighlightedCode language="bash" code={output()} style={TRANSPARENT} wrap />
            )}
          </Scroll>
        ) : null
      }
    </View>
  );
}

export function ReplyCommandCode(props: ReplyCommandCodeProps) {
  const command = () => props.command ?? IDLE_COMMAND;
  const runID = computed(() => command().run?.shell.id);
  const button = (
    <>
      <ReplyCommandButton command={command()} testID={part(props.testID, "run")} />
      <ReplyTerminalButton
        directory={props.directory}
        language={props.language}
        source={props.source}
        available={props.terminalAvailable ?? true}
        startTerminal={props.startTerminal}
        testID={part(props.testID, "terminal")}
      />
    </>
  );
  const output = () => {
    if (runID() === undefined) return null;
    return untracked(() => {
      const run = command().run;
      return run ? (
        <ReplyCommandOutput
          run={command().run ?? run}
          liveOutput={props.liveOutput}
          renderOutput={props.renderOutput}
          testID={part(props.testID, "output")}
        />
      ) : null;
    });
  };
  return props.children({ button, output });
}
