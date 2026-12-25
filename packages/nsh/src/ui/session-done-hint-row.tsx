import { cleanup, effect, inputModality, keymap, signal, Text, View } from "nsh";

import type { Session, SessionStatus } from "@/lib/opencode/model";
import { isDoneSuggested } from "@/lib/sessionWorkMetadata";
import { useUIStore } from "@/stores/useUIStore";
import type { leaveFinishedSessions } from "@/lib/sessionTabs";
import type { setSessionWorkState } from "@/sync/session-actions";
import type { settleRunningOperatorChildren } from "@/sync/operator-children-done";

import { t } from "../lib/i18n";
import { captureRuntimeInstance } from "../state/runtime-switch";
import { Button } from "./button";
import { Icon } from "./icon";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";

export type SessionDoneHintRowProps = {
  sessionId: string | null;
  directory?: string;
  session?: Session | null;
  status?: SessionStatus;
  settleRunningOperatorChildren?: typeof settleRunningOperatorChildren;
  setSessionWorkState?: typeof setSessionWorkState;
  leaveFinishedSessions?: typeof leaveFinishedSessions;
  pending?: boolean;
  testID?: string;
};


type DoneHintActionProps = {
  id?: string;
  disabled: boolean;
  onPress: () => void;
};

function DoneHintAction(props: DoneHintActionProps) {
  const hovered = signal(false);
  const focused = signal(false);
  const dismissed = signal(false);
  const id = (part: string) => props.id ? `${props.id}-${part}` : undefined;

  effect(() => {
    if (dismissed() || (!hovered() && !focused())) return;
    cleanup(keymap.bind("escape", () => dismissed.set(true)));
  });

  return (
    <View
      class="shrink-0"
      onMouseLeave={() => {
        hovered.set(false);
        dismissed.set(false);
      }}
      onFocusIn={() => focused.set(inputModality() !== "pointer")}
      onFocusOut={() => {
        focused.set(false);
        dismissed.set(false);
      }}
    >
      <Tooltip
        testID={id("tooltip")}
        triggerTestID={id("trigger")}
        side="top"
        sideOffset={6}
        open={dismissed() ? false : focused() && !props.disabled ? true : undefined}
        onOpenChange={(open) => hovered.set(open)}
        class="max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]"
        content={<Text>{t("contextTooltips.chat.markDone")}</Text>}
      >
        <Button
          testID={id("action")}
          variant="ghost"
          size="sm"
          disabled={props.disabled}
          onPress={() => {
            if (focused() || hovered()) dismissed.set(true);
            props.onPress();
          }}
          class={`shrink-0 text-status-success/80 hover:bg-transparent hover:text-status-success max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9 max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]`}
          label={t("chat.work.doneHint.action")}
        />
      </Tooltip>
    </View>
  );
}

export function SessionDoneHintRow(props: SessionDoneHintRowProps) {
  const pending = signal(false);
  let mounted = true;
  cleanup(() => { mounted = false; });
  const disabled = () => pending() || props.pending === true;
  const visible = () =>
    Boolean(props.sessionId && props.session?.id === props.sessionId) &&
    useUIStore((state) => state.sessionWorkEnabled && state.sessionDoneHintEnabled) &&
    (!props.status || props.status.type === "idle") &&
    isDoneSuggested(props.session);

  const markDone = async () => {
    const { sessionId, directory, settleRunningOperatorChildren, setSessionWorkState, leaveFinishedSessions } = props;
    if (!sessionId || !setSessionWorkState || disabled() || !visible()) return;

    const isCurrentRuntime = captureRuntimeInstance();
    pending.set(true);
    try {
      if (!await (settleRunningOperatorChildren?.([sessionId]) ?? true)) return;
      if (!isCurrentRuntime()) return;
      const session = await setSessionWorkState(sessionId, directory, "done");
      if (session && isCurrentRuntime()) leaveFinishedSessions?.([sessionId]);
    } catch {
      if (isCurrentRuntime()) toast.error(t("sessions.sidebar.session.work.updateFailed"));
    } finally {
      if (mounted) pending.set(false);
    }
  };

  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  return () => visible() ? (
    <View
      testID={props.testID}
      class={`w-full flex-row items-center gap-2 border-b border-oc-edge ps-3 pe-1.5 h-8 max-[1025px]:pointer-coarse:h-10`}
    >
      <View class="shrink-0" accessibilityElementsHidden>
        <Icon name="check" testID={id("icon")} class="size-3.5 text-muted-foreground" />
      </View>
      <Text testID={id("text")} class="min-w-0 flex-1 truncate text-start text-sm text-muted-foreground">
        {t("chat.work.doneHint.text")}
      </Text>
      <DoneHintAction id={props.testID} disabled={disabled()} onPress={markDone} />
    </View>
  ) : null;
}
