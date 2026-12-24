import { cleanup, computed, inputModality, platform, signal, Text, View, windowSize } from "nsh";
import type { KeyEvent, ViewRef } from "nsh";
import { HoverCard } from "nsh/base";

import { formatSessionActivityDuration } from "@/components/session/sessionActivityDurationFormat";
import type { RunningImageJob } from "@/lib/opencode/background-image";
import type { ShellToStop } from "@/lib/opencode/background-shell";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import type { TrackedShell } from "@/sync/background-shells";

import { t, translate } from "../lib/i18n";
import { Button } from "./button";
import { clockStep } from "./clock";
import { DROPDOWN_MENU_ORIGIN } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { mouseRest } from "./mouse-rest";
import { longPressTooltip } from "./row-tooltip";
import { ScrollableOverlay } from "./scrollable-overlay";
import { toast } from "./toast";
import { TooltipContent } from "./tooltip";

type StopRequest = {
  sessionID: string;
  sessionDirectory?: string | null;
  shells: readonly [ShellToStop, ...ShellToStop[]];
};

export type BackgroundShellsStripProps = {
  sessionId: string | null;
  directory?: string;
  shells?: readonly TrackedShell[];
  images?: readonly RunningImageJob[];
  foregroundStoppingIds?: ReadonlySet<string>;
  stopBackgroundShells?: (request: StopRequest) => Promise<void>;
  now?: number;
  defaultExpanded?: boolean;
  testID?: string;
};

const TOUCH = platform.idiom === "phone" || platform.idiom === "pad";
const ROW = `h-8 max-[1025px]:pointer-coarse:h-10 flex-row items-center gap-2 ps-3`;
const META = "shrink-0 text-[12.5px] leading-[18px] text-muted-foreground";
const CODE = "font-mono text-[12px]";
const CONTROL = "h-7 flex-row items-center rounded-[7px] focus-visible:bg-interactive-hover";
const DETAILS_DELAY = 500;

function ShellElapsed(props: { id?: string; startedAt: number; now?: number }) {
  const second = clockStep(() => props.now === undefined, "second");
  const now = computed(() => {
    if (props.now !== undefined) return props.now;
    second();
    return Date.now();
  });
  const label = () => formatSessionActivityDuration(now() - props.startedAt, translate);
  return (
    <Text
      testID={props.id}
      class={`${META} tabular-nums`}
      tooltip={<TooltipContent delay={500}><Text>{t("chat.backgroundShells.elapsed", { duration: label() })}</Text></TooltipContent>}
    >
      {label()}
    </Text>
  );
}

function controlHint(onPress: () => void) {
  const keyboard = signal<boolean | undefined>(undefined);
  const touch = longPressTooltip();
  return {
    open: () => keyboard() ?? touch.open(),
    onFocus: () => {
      if (inputModality() === "keyboard") keyboard.set(true);
    },
    onBlur: () => keyboard.set(undefined),
    onMouseLeave: () => {
      if (keyboard() === false) keyboard.set(undefined);
    },
    onKeyDown: (event: KeyEvent) => {
      if (event.key === "Escape") keyboard.set(false);
    },
    onLongPress: TOUCH ? touch.onLongPress : undefined,
    onPress: () => {
      if (keyboard() === true) keyboard.set(false);
      onPress();
    },
  };
}

function StopButton(props: { id?: string; label: string; name: string; hint: string; disabled: boolean; onPress: () => void }) {
  const tooltip = controlHint(() => props.onPress());
  return (
    <View
      class="shrink-0"
      tooltip={<TooltipContent testID={part(props.id, "tooltip")} sideOffset={6} delay={0} open={tooltip.open()}><Text>{props.hint}</Text></TooltipContent>}
      delayLongPress={600}
      onLongPress={tooltip.onLongPress}
      onMouseLeave={tooltip.onMouseLeave}
      onFocusIn={tooltip.onFocus}
      onFocusOut={tooltip.onBlur}
      onKeyDown={tooltip.onKeyDown}
      focusable={false}
    >
      <Button
        testID={props.id}
        variant="ghost"
        size="sm"
        label={props.label}
        accessibilityLabel={props.name}
        disabled={props.disabled}
        onPress={tooltip.onPress}
        class="text-status-error/80 hover:bg-transparent hover:text-status-error focus-visible:bg-interactive-hover"
      />
    </View>
  );
}

function part(id: string | undefined, suffix: string): string | undefined {
  return id === undefined ? undefined : `${id}-${suffix}`;
}

function CommandDetails(props: { id?: string; command: string }) {
  const open = signal(false);
  const rest = mouseRest(DETAILS_DELAY, () => open.set(true));
  cleanup(rest.stop);
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(closeTimer));
  const showOnTouch = () => {
    clearTimeout(closeTimer);
    open.set(true);
    closeTimer = setTimeout(() => open.set(false), 1600);
  };
  const maxHeight = () => windowSize().height / 2;
  return (
    <HoverCard
      class="min-w-0 flex-1"
      open={open()}
      onOpenChange={(event) => {
        if (TOUCH && event.reason === "triggerPress") return;
        if (!event.open) rest.dismiss();
        open.set(event.open);
      }}
      placement="top"
      offset={6}
      openDelay={Infinity}
      popupClass={`transition duration-[251ms] ease-[cubic-bezier(0.26,0.2,0.13,1)] motion-reduce:transition-opacity ${DROPDOWN_MENU_ORIGIN.top.center}`}
      popupStartingClass="opacity-0 scale-95"
      popupEndingClass="opacity-0 scale-95 duration-[110ms] ease-in"
      trigger={
        <View
          testID={props.id}
          focusable={false}
          delayLongPress={600}
          onLongPress={TOUCH ? showOnTouch : undefined}
          onMouseEnter={rest.events.onMouseEnter}
          onMouseMove={rest.events.onMouseMove}
          onMouseLeave={rest.events.onMouseLeave}
        >
          <Text class={`truncate ${CODE} leading-[18px] text-foreground`}>{props.command}</Text>
        </View>
      }
    >
      <View
        testID={part(props.id, "tooltip")}
        class="rounded-xl border border-oc-edge bg-oc-glass-tooltip px-3 py-1.5 text-surface-elevated-foreground backdrop-blur-[22px] dark:backdrop-blur-[26px]"
        style={{ maxWidth: Math.min(576, windowSize().width * 0.9) }}
      >
        <ScrollableOverlay
          outerClass={`w-auto max-h-[${maxHeight()}px]`}
          class={`w-auto max-h-[${maxHeight()}px]`}
          contentClass="w-auto"
          fillContainer={false}
          disableHorizontal
        >
          <Text class={`${CODE} leading-[18px] whitespace-pre-wrap break-words`}>{props.command}</Text>
        </ScrollableOverlay>
      </View>
    </HoverCard>
  );
}

function ShellRow(props: {
  id?: string;
  shell: TrackedShell;
  fromSubagent: boolean;
  now?: number;
  stopping: boolean;
  onStop: () => void;
}) {
  return (
    <View testID={props.id} class={`${ROW} pe-1.5`}>
      <Icon name="terminal-box" class="size-3.5 text-muted-foreground" />
      <CommandDetails id={part(props.id, "command")} command={props.shell.command} />
      <If when={props.fromSubagent}><Text testID={part(props.id, "subagent")} class={META}>{t("chat.backgroundShells.subagent")}</Text></If>
      <ShellElapsed id={part(props.id, "elapsed")} startedAt={props.shell.startedAt} now={props.now} />
      <StopButton
        id={part(props.id, "stop")}
        label={t("chat.backgroundShells.stop")}
        name={t("chat.backgroundShells.stopAria", { command: props.shell.command })}
        hint={t("contextTooltips.chat.shellStop")}
        disabled={props.stopping}
        onPress={props.onStop}
      />
    </View>
  );
}

function ImageRow(props: { id?: string; job: RunningImageJob; fromSubagent: boolean; now?: number }) {
  const tooltip = longPressTooltip();
  const id = () => part(props.id, "image");
  return (
    <View testID={props.id} class={`${ROW} pe-3`}>
      <Icon name="image" class="size-3.5 text-muted-foreground" />
      <Text testID={part(props.id, "generating")} class="shrink-0 text-[13.5px] leading-[20px] text-foreground">{t("chat.backgroundImages.generating")}</Text>
      <View
        testID={id()}
        class="min-w-0 flex-1"
        focusable={false}
        onLongPress={TOUCH ? tooltip.onLongPress : undefined}
        delayLongPress={600}
        tooltip={
          <TooltipContent
            testID={part(id(), "tooltip")}
            sideOffset={6}
            delay={DETAILS_DELAY}
            open={tooltip.open()}
            class={`max-w-[${Math.min(576, windowSize().width * 0.9)}px]`}
          >
            <Text class={`${CODE} leading-[18px] break-words`}>{props.job.path}</Text>
            <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{props.job.model}</Text>
          </TooltipContent>
        }
      >
        <Text class={`truncate ${CODE} leading-[18px] text-muted-foreground`}>{props.job.path.split(/[\\/]/).filter(Boolean).at(-1) ?? props.job.path}</Text>
      </View>
      <If when={props.fromSubagent}><Text testID={part(props.id, "subagent")} class={META}>{t("chat.backgroundShells.subagent")}</Text></If>
      <ShellElapsed id={part(props.id, "elapsed")} startedAt={props.job.startedAt} now={props.now} />
    </View>
  );
}

function CountButton(props: {
  id?: string;
  count: number;
  includesImages: boolean;
  onlyImages: boolean;
  expanded: boolean;
  controls: ViewRef | null;
  onPress: () => void;
}) {
  const label = () => t(props.includesImages ? "chat.backgroundWork.count" : "chat.backgroundShells.count", { count: props.count });
  const tooltip = controlHint(() => props.onPress());
  return (
    <View
      testID={props.id}
      role="button"
      accessibilityLabel={label()}
      accessibilityControls={props.expanded ? props.controls : null}
      accessibilityState={{ expanded: props.expanded }}
      onPress={tooltip.onPress}
      onFocus={tooltip.onFocus}
      onBlur={tooltip.onBlur}
      onKeyDown={tooltip.onKeyDown}
      onMouseLeave={tooltip.onMouseLeave}
      onLongPress={tooltip.onLongPress}
      delayLongPress={600}
      tooltip={
        <TooltipContent testID={part(props.id, "tooltip")} delay={0} sideOffset={6} open={tooltip.open()}>
          <Text>{t(props.expanded ? "contextTooltips.chat.shellsHide" : "contextTooltips.chat.shellsShow")}</Text>
        </TooltipContent>
      }
      class={`${CONTROL} min-w-0 flex-1 shrink justify-start gap-2 text-sm leading-5 font-normal text-muted-foreground hover:bg-transparent hover:text-foreground`}
    >
      <Icon name={props.onlyImages ? "image" : "terminal-box"} class="size-3.5" />
      <Text class="min-w-0 flex-1 truncate text-start">{label()}</Text>
      <Icon name={props.expanded ? "arrow-up-s" : "arrow-down-s"} class="size-4" />
    </View>
  );
}

export function BackgroundShellsStrip(props: BackgroundShellsStripProps) {
  const expanded = signal(props.defaultExpanded ?? false);
  const list = signal<ViewRef | null>(null);
  const stoppingIds = signal<ReadonlySet<string>>(new Set());
  const shells = () => props.shells ?? [];
  const images = () => props.images ?? [];
  const count = () => shells().length + images().length;
  const stopping = (id: string) => stoppingIds().has(id) || props.foregroundStoppingIds?.has(id) === true;

  const stop = (requested: readonly TrackedShell[]) => {
    const send = props.stopBackgroundShells;
    if (!send) return;
    const pending = requested.filter((shell) => !stopping(shell.id));
    if (pending.length === 0) return;
    const rootSessionId = props.sessionId;
    const rootDirectory = props.directory;
    const sessions = useGlobalSessionsStore.getState().entityById;
    stoppingIds.set(new Set([...stoppingIds(), ...pending.map((shell) => shell.id)]));

    const bySession = new Map<string, [ShellToStop, ...ShellToStop[]]>();
    for (const shell of pending) {
      const request = { shellID: shell.id, shellDirectory: shell.directory, command: shell.command };
      const group = bySession.get(shell.sessionID);
      if (group) group.push(request);
      else bySession.set(shell.sessionID, [request]);
    }

    for (const [sessionID, commands] of bySession) {
      const sessionDirectory = sessionID === rootSessionId
        ? rootDirectory
        : sessions.get(sessionID)?.directory ?? commands[0].shellDirectory;
      const sendGroup = async () => {
        try {
          await send({ sessionID, sessionDirectory, shells: commands });
        } catch {
          const next = new Set(stoppingIds());
          for (const { shellID } of commands) next.delete(shellID);
          stoppingIds.set(next);
          toast.error(t("chat.toolPart.background.stopFailed"));
        }
      };
      void sendGroup();
    }
  };

  const rows = () => (
    <>
      <Each of={shells()} key={(shell) => shell.id}>{(shell) => (
        <ShellRow
          id={part(props.testID, `shell-${shell().id}`)}
          shell={shell()}
          fromSubagent={shell().sessionID !== props.sessionId}
          stopping={!props.stopBackgroundShells || stopping(shell().id)}
          now={props.now}
          onStop={() => stop([shell()])}
        />
      )}</Each>
      <Each of={images()} key={(job) => job.id}>{(job) => (
        <ImageRow id={part(props.testID, `job-${job().id}`)} job={job()} fromSubagent={job().sessionID !== props.sessionId} now={props.now} />
      )}</Each>
    </>
  );

  return (
    <If when={Boolean(props.sessionId) && count() > 0}>
      <View
        testID={props.testID}
        role="group"
        accessibilityLabel={t(images().length ? "chat.backgroundWork.aria" : "chat.backgroundShells.aria")}
        class="border-b border-oc-edge"
      >
        <If when={count() > 1} else={rows()}>
          <View testID={part(props.testID, "header")} class={`${ROW} pe-1.5`}>
            <CountButton
              id={part(props.testID, "toggle")}
              count={count()}
              includesImages={images().length > 0}
              onlyImages={shells().length === 0}
              expanded={expanded()}
              controls={list()}
              onPress={() => expanded.set(!expanded())}
            />
            <If when={shells().length > 0}>
              <StopButton
                id={part(props.testID, "stop-all")}
                label={t("chat.backgroundShells.stopAll")}
                name={t("chat.backgroundShells.stopAll")}
                hint={t("contextTooltips.chat.shellStopAll")}
                disabled={!props.stopBackgroundShells || shells().every((shell) => stopping(shell.id))}
                onPress={() => stop(shells())}
              />
            </If>
          </View>
          <If when={expanded()}>
            <View testID={part(props.testID, "list")} ref={list.set}>{rows()}</View>
          </If>
        </If>
      </View>
    </If>
  );
}
