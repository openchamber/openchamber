import { computed, PanResponder, signal, Text, View } from "nsh";
import type { JSX } from "nsh";
import { agentLabel } from "@/lib/agentLabel";
import { getQueuedMessagePreview } from "@/lib/messages/queuedMessagePreview";
import type { MessageQueueTarget, PendingQueueDrag, PendingQueueItem, QueuedMessage } from "@/stores/messageQueueStore";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import { withAttachmentChips } from "./attachment-citation-chips";
import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";
import { t, translate } from "../lib/i18n";

export type QueuedMessagesStripProps = {
  target: MessageQueueTarget | null;
  composerAgentName: string | null | undefined;
  onEditMessage?: (messageId: string) => void;
  onSendMessage?: (messageId: string) => void;
  queuedMessages?: readonly QueuedMessage[];
  removeFromQueue?: (target: MessageQueueTarget, messageId: string) => void;
  reorderQueue?: (target: MessageQueueTarget, fromId: string, toId: string, drag?: PendingQueueDrag) => void;
  capturePendingQueueItem?: (target: MessageQueueTarget, messageId: string) => PendingQueueItem | undefined;
  offline?: boolean;
  agentColorClass?: (agentName: string) => string | undefined;
  testID?: string;
};

const ROW_ACTION_CLASS = "shrink-0 text-muted-foreground hover:bg-transparent hover:text-foreground";
const ROW_CLASS = "h-8 min-w-0 flex-row items-center gap-2 ps-3 pe-1.5";
const DRAG_DISTANCE = 8;
const EMPTY_QUEUE: readonly QueuedMessage[] = [];

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

function QueuedMessageAgentBadge(props: { agentName: string; agentColorClass?: (agentName: string) => string | undefined; testID?: string }) {
  const knownAgent = () => useConfigStore((state) => state.agents.find((agent) => agent.name === props.agentName));
  const label = () => agentLabel(knownAgent() ?? { name: props.agentName, displayName: "" }, translate);
  return (
    <Tooltip
      triggerTestID={props.testID}
      triggerClass={cx("min-w-0 max-w-[40%] shrink flex-row items-center gap-1.5 text-[13.5px] leading-[20px] font-medium", props.agentColorClass?.(props.agentName))}
      side="top"
      sideOffset={6}
      content={<Text>{t("chat.queuedMessage.sendsAsAgent", { agent: label() })}</Text>}
    >
      <View class="min-w-0 flex-row items-center gap-1.5">
        <Icon name="ai-agent" class="size-3.5 shrink-0" />
        <Text class="truncate">{label()}</Text>
      </View>
    </Tooltip>
  );
}

type RowProps = {
  message: QueuedMessage;
  target: MessageQueueTarget;
  composerAgentName: string | null | undefined;
  writable: boolean;
  onEdit: (message: QueuedMessage) => void;
  onSend: (message: QueuedMessage) => void;
  onRemove: (message: QueuedMessage) => void;
  offline: boolean;
  agentColorClass?: (agentName: string) => string | undefined;
  lead: JSX.Element;
  testID?: string;
};

function RowAction(props: { tooltip: string; onPress: () => void; disabled?: boolean; accessibilityLabel?: string; testID?: string; children: JSX.Element }) {
  return (
    <Tooltip side="top" sideOffset={6} content={<Text>{props.tooltip}</Text>}>
      <Button
        testID={props.testID}
        variant="ghost"
        size="sm"
        disabled={props.disabled}
        onPress={props.onPress}
        accessibilityLabel={props.accessibilityLabel}
        class={ROW_ACTION_CLASS}
      >
        {props.children}
      </Button>
    </Tooltip>
  );
}

function QueuedMessageRow(props: RowProps) {
  const firstLine = () => getQueuedMessagePreview(props.message);
  const capturedAgentName = () => props.message.sendConfig?.agent;
  const attachmentCount = () => props.message.attachments?.length ?? 0;
  const filenames = () => (props.message.attachments ?? []).map((file) => file.filename);
  return (
    <>
      {props.lead}
      {props.message.goal ? (
        <View
          testID={part(props.testID, "goal")}
          role="image"
          accessibilityLabel={t("chat.queuedMessage.goal")}
          tooltip={<Text>{t("chat.queuedMessage.goal")}</Text>}
          class="shrink-0 flex-row text-status-info"
        >
          <Icon name="target-fill" class="size-3.5" />
        </View>
      ) : null}
      <Text testID={part(props.testID, "text")} class="min-w-0 flex-1 truncate text-[14px] leading-[20px] text-foreground">
        {firstLine() ? withAttachmentChips(firstLine(), filenames(), `queued-${props.message.id}`) : t("chat.queuedMessage.empty")}
        {attachmentCount() > 0 ? <Text class="ms-1 text-muted-foreground">{t("chat.queuedMessage.attachments", { count: attachmentCount() })}</Text> : null}
      </Text>
      {capturedAgentName() && capturedAgentName() !== props.composerAgentName ? (
        <QueuedMessageAgentBadge testID={part(props.testID, "agent")} agentName={capturedAgentName() ?? ""} agentColorClass={props.agentColorClass} />
      ) : null}
      {!props.message.scheduledTask && props.writable ? (
        <>
          <RowAction testID={part(props.testID, "edit")} tooltip={t("contextTooltips.chat.queueEdit")} onPress={() => props.onEdit(props.message)}>
            <Icon name="edit" class="size-3.5" />
            <Text>{t("chat.queuedMessage.edit")}</Text>
          </RowAction>
          <RowAction
            testID={part(props.testID, "send")}
            tooltip={t("contextTooltips.chat.queueSend")}
            disabled={props.offline}
            onPress={() => props.onSend(props.message)}
          >
            <Icon name="send-plane" class="size-3.5" />
            <Text>{t(props.offline ? "connection.unavailable.reconnectToSend" : "chat.queuedMessage.send")}</Text>
          </RowAction>
        </>
      ) : null}
      <RowAction
        testID={part(props.testID, "remove")}
        tooltip={t("chat.queuedMessage.removeAria")}
        accessibilityLabel={t("chat.queuedMessage.removeAria")}
        onPress={() => props.onRemove(props.message)}
      >
        <Icon name="close" class="size-4" />
      </RowAction>
    </>
  );
}

type Drag = { id: string; offset: number; pending?: PendingQueueDrag };

export function QueuedMessagesStrip(props: QueuedMessagesStripProps) {
  const expanded = () => useUIStore((state) => state.messageQueueExpanded);
  const queuedMessages = () => (props.target ? props.queuedMessages ?? EMPTY_QUEUE : EMPTY_QUEUE);
  const drag = signal<Drag | null>(null);
  const boxes = new Map<string, { y: number; height: number }>();

  const writable = () => props.onEditMessage !== undefined && props.onSendMessage !== undefined;
  const edit = (message: QueuedMessage) => props.onEditMessage?.(message.id);
  const send = (message: QueuedMessage) => props.onSendMessage?.(message.id);
  const remove = (message: QueuedMessage) => {
    if (props.target) props.removeFromQueue?.(props.target, message.id);
  };

  const overId = ({ id, offset }: Drag): string => {
    const source = boxes.get(id);
    if (!source) return id;
    const center = source.y + source.height / 2 + offset;
    let closest = id;
    let distance = Math.abs(offset);
    for (const message of queuedMessages()) {
      const box = boxes.get(message.id);
      if (!box) continue;
      const next = Math.abs(center - box.y - box.height / 2);
      if (next < distance) {
        distance = next;
        closest = message.id;
      }
    }
    return closest;
  };

  const shift = computed(() => {
    const moved = drag();
    if (!moved) return null;
    const ids = queuedMessages().map((message) => message.id);
    return { ids, from: ids.indexOf(moved.id), to: ids.indexOf(overId(moved)), height: boxes.get(moved.id)?.height ?? 0 };
  });
  const shiftOf = (id: string): number => {
    const moved = shift();
    if (!moved) return 0;
    const at = moved.ids.indexOf(id);
    if (at > moved.from && at <= moved.to) return -moved.height;
    return at < moved.from && at >= moved.to ? moved.height : 0;
  };

  const finish = (id: string, commit: boolean) => {
    const moved = drag();
    drag.set(null);
    const target = props.target;
    if (!commit || !moved || moved.id !== id || !target) return;
    const closest = overId(moved);
    if (closest !== id) props.reorderQueue?.(target, id, closest, moved.pending);
  };

  function SortableRow(rowProps: { message: QueuedMessage; target: MessageQueueTarget }) {
    const id = () => rowProps.message.id;
    const moving = () => (drag()?.id === id() ? drag()?.offset : undefined);
    const pan = PanResponder.create({
      onMoveShouldSetPanResponder: (_event, gesture) => props.reorderQueue !== undefined && Math.hypot(gesture.dx, gesture.dy) >= DRAG_DISTANCE,
      onPanResponderGrant: (_event, gesture) => {
        const item = props.capturePendingQueueItem?.(rowProps.target, id());
        drag.set({ id: id(), offset: gesture.dy, pending: item ? { id: id(), item } : undefined });
      },
      onPanResponderMove: (_event, gesture) => {
        const current = drag();
        if (current?.id === id()) drag.set({ ...current, offset: gesture.dy });
      },
      onPanResponderRelease: () => finish(id(), true),
      onPanResponderTerminate: () => finish(id(), false),
    });
    const rowID = () => part(props.testID, `row-${id()}`);
    return (
      <View
        testID={rowID()}
        onLayout={({ bounds }) => boxes.set(id(), { y: bounds.origin.y, height: bounds.size.height })}
        class={cx(ROW_CLASS, moving() !== undefined ? "relative z-10 opacity-60" : drag() && "transition-transform duration-200")}
        style={{ transform: drag() ? [{ translateY: moving() ?? shiftOf(id()) }] : undefined }}
      >
        <QueuedMessageRow
          testID={rowID()}
          message={rowProps.message}
          target={rowProps.target}
          composerAgentName={props.composerAgentName}
          writable={writable()}
          onEdit={edit}
          onSend={send}
          onRemove={remove}
          offline={props.offline === true}
          agentColorClass={props.agentColorClass}
          lead={
            <Tooltip side="top" sideOffset={6} content={<Text>{t("chat.queuedMessage.reorderAria")}</Text>}>
              <View
                testID={part(rowID(), "handle")}
                role="button"
                accessibilityLabel={t("chat.queuedMessage.reorderAria")}
                class="size-3.5 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground"
                {...pan.panHandlers}
              >
                <Icon name="draggable" class="size-3.5" />
              </View>
            </Tooltip>
          }
        />
      </View>
    );
  }

  return () => {
    const target = props.target;
    const messages = queuedMessages();
    if (!target || messages.length === 0) return null;
    const first = messages[0];
    if (messages.length === 1 && first) {
      return (
        <View testID={props.testID} role="group" accessibilityLabel={t("chat.queuedMessage.title")} class={cx(ROW_CLASS, "border-b border-edge")}>
          <QueuedMessageRow
            testID={part(props.testID, `row-${first.id}`)}
            message={first}
            target={target}
            composerAgentName={props.composerAgentName}
            writable={writable()}
            onEdit={edit}
            onSend={send}
            onRemove={remove}
            offline={props.offline === true}
            agentColorClass={props.agentColorClass}
            lead={<Icon testID={part(props.testID, "lead")} name="time" class="size-3.5 shrink-0 text-muted-foreground" />}
          />
        </View>
      );
    }
    return (
      <View testID={props.testID} role="group" accessibilityLabel={t("chat.queuedMessage.title")} class="border-b border-edge">
        <View class="h-8 flex-row items-center ps-3 pe-3">
          <Tooltip
            triggerClass="min-w-0 flex-1 shrink"
            side="top"
            sideOffset={6}
            content={<Text>{t(expanded() ? "contextTooltips.chat.queueHide" : "contextTooltips.chat.queueShow")}</Text>}
          >
            <TooltipPressable
              testID={part(props.testID, "header")}
              role="button"
              accessibilityState={{ expanded: expanded() }}
              onPress={() => useUIStore.getState().setMessageQueueExpanded(!expanded())}
              class="h-7 min-w-0 flex-row items-center justify-start gap-2 whitespace-nowrap rounded-[7px] px-0 text-[14px] leading-[20px] font-normal text-muted-foreground hover:text-foreground"
            >
              <Icon name="time" class="size-3.5 shrink-0" />
              <Text class="min-w-0 flex-1 truncate text-start">{`${t("chat.queuedMessage.title")} ${messages.length}`}</Text>
              <Icon name={expanded() ? "arrow-up-s" : "arrow-down-s"} class="size-4 shrink-0" />
            </TooltipPressable>
          </Tooltip>
        </View>
        {expanded() ? (
          <ScrollableOverlay outerClass="max-h-40" disableHorizontal fillContainer={false}>
            {messages.map((message) => (
              <SortableRow message={message} target={target} />
            ))}
          </ScrollableOverlay>
        ) : null}
      </View>
    );
  };
}
