import { cleanup, effect, signal, Text, untracked, View } from "nsh";
import { EMPTY_GUEST_CONNECTION, OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL, type HostReadyContext } from "@openchamber/sdk";

import { useChatSessionSelection } from "@/components/chat/chatColumnSession";
import { usePanelItem } from "@/components/layout/usePanelItem";
import { useThemeSystem } from "@/contexts/useThemeSystem";
import { useEffectiveDirectory } from "@/hooks/useEffectiveDirectory";
import { usePageColors } from "@/hooks/usePageColors";
import { copyTextToClipboard } from "@/lib/clipboard";
import { useTabletLayout } from "@/lib/device";
import { guestMay, isGuestActive } from "@/lib/guests/capabilities";
import { createGuestFrameSubscriptions } from "@/lib/guests/frame-subscriptions";
import { buildSessionMessage, guestSessionModelId, pushGuestHostState, toGuestSessionSnapshot } from "@/lib/guests/host-bridge";
import { answerMachineGuest } from "@/lib/guests/machine-bridge";
import { loadMachineGuestDocument, machineFrameMessageSchema } from "@/lib/guests/machine-client";
import { machineGuestOfMode, machineGuestReads, useMachineGuest } from "@/lib/guests/machine-store";
import { useI18n } from "@/lib/i18n/useI18n";
import { machinePathOf, nodeDirectoryKey, nodeIdOfLocation } from "@/lib/locations/location";
import { isNodeUnreachable, useNodeMark } from "@/lib/locations/nodes-store";
import { subscribeOpenchamberEvents } from "@/lib/openchamberEvents";
import { getRuntimeKey, subscribeRuntimeEndpointWillChange } from "@/lib/runtime-switch";
import { isMobileSurfaceRuntime } from "@/lib/runtimeSurface";
import { machinePluginMode, pluginIdFromMode } from "@/lib/surfaces/modes";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useSessionStatus } from "@/sync/sync-context";

import { createGuestFrameChannel, framePortsOf } from "../../host/guest-frame-channel";
import { t } from "../../lib/i18n";
import { memo } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { Button } from "../../ui/button";
import { cx } from "../../ui/class-names";
import { GuestFrameView } from "../../ui/guest-frame-view";
import { useMobileAppActions } from "../../ui/mobile-app-scope";
import type { PluginPaneProps } from "../../ui/plugin-pane";
import { guestHostDevice, guestHostTheme } from "./ready-context";
import { showGuestToast } from "./toast";

type MachineGuestPaneProps = Pick<PluginPaneProps, "block" | "onResize" | "pinnedDirectory" | "pinnedSessionId" | "testID"> & {
  nodeId: string;
  guestId: string;
  active: boolean;
};

const sameContext = (a: HostReadyContext | null, b: HostReadyContext | null) =>
  a?.item === b?.item && JSON.stringify(a) === JSON.stringify(b);

const sameExceptSession = (a: HostReadyContext, b: HostReadyContext) => a.item === b.item &&
  JSON.stringify({ ...a, session: null }) === JSON.stringify({ ...b, session: null });

function useMachineGuestContext({ nodeId, guestId, active, block, pinnedDirectory, pinnedSessionId }: MachineGuestPaneProps) {
  const guest = useMachineGuest(nodeId, guestId);
  const mark = useNodeMark(nodeId);
  const { currentTheme } = useThemeSystem();
  const colors = usePageColors();
  const tablet = useTabletLayout().enabled;
  const { locale } = useI18n();
  const windowFolder = useEffectiveDirectory() ?? null;
  const folder = pinnedDirectory ?? windowFolder;
  const { sessionId: selectedSession } = useChatSessionSelection();
  const sessionId = pinnedSessionId ?? selectedSession;
  const pinned = pinnedDirectory !== undefined || pinnedSessionId !== undefined;
  const { item: panelItem, postItem } = usePanelItem({
    guestId: pluginIdFromMode(machinePluginMode(nodeId, guestId)),
    guest,
    directory: folder ?? undefined,
    surface: block ? "block" : "panel",
    headless: false,
    itemProp: undefined,
    panelOpen: active,
    bindingKey: pinned ? JSON.stringify([pinnedDirectory ?? null, pinnedSessionId ?? null]) : null,
  });
  const item = panelItem && "sessionId" in panelItem && panelItem.sessionId !== sessionId ? null : panelItem;
  const session = useGlobalSessionsStore((state) => sessionId ? state.entityById.get(sessionId) : undefined);
  const status = useSessionStatus(sessionId ?? "", session?.directory);
  const ready: HostReadyContext | null = folder && nodeIdOfLocation(folder) === nodeId ? {
    theme: guestHostTheme(currentTheme, colors),
    locale,
    device: guestHostDevice(isMobileSurfaceRuntime(), tablet),
    directory: machinePathOf(folder),
    session: session && nodeIdOfLocation(session.directory) === nodeId
      ? toGuestSessionSnapshot({
        id: session.id,
        title: session.title,
        agent: session.agent,
        model: guestSessionModelId(session.model),
        busy: status?.type === "busy" || status?.type === "retry",
      })
      : null,
    surface: block ? "block" : "panel",
    block: block?.call,
    connection: EMPTY_GUEST_CONNECTION,
    settings: {},
    item,
    features: {},
  } : null;
  return { guest, mark, ready, postItem };
}

export function MachineGuestPane(props: MachineGuestPaneProps) {
  const useContext = () => useMachineGuestContext(props);
  const context = useHook(useContext);
  const attempt = signal(0);
  const retry = () => attempt.update((value) => value + 1);
  const ready = memo(() => context().ready, sameContext);
  const instance = () => {
    const guest = context().guest;
    const entry = guest ? props.block?.entry ?? guest.entry : undefined;
    const key = JSON.stringify([getRuntimeKey(), props.nodeId, props.guestId, guest?.storageId, entry, guest?.version, guest?.revision, attempt()]);
    return { key, name: guest?.name ?? "", entry: entry ?? null };
  };

  return (
    <Each of={[instance()]} key={(shown) => shown.key}>
      {(shown) => {
        const { key, name, entry } = untracked(shown);
        return <MachineFrame
          nodeId={props.nodeId}
          guestId={props.guestId}
          name={name}
          entry={entry}
          documentKey={key}
          block={props.block}
          onResize={props.onResize}
          active={props.active}
          ready={ready()}
          postItem={context().postItem}
          mark={context().mark}
          retry={retry}
          testID={props.testID}
        />;
      }}
    </Each>
  );
}

function MachineFrame(props: MachineGuestPaneProps & {
  name: string;
  entry: string | null;
  documentKey: string;
  mark: ReturnType<typeof useNodeMark>;
  ready: HostReadyContext | null;
  postItem: ReturnType<typeof usePanelItem>["postItem"];
  retry: () => void;
}) {
  const { nodeId, guestId, entry } = props;
  const mobile = useMobileAppActions();
  const inBlock = untracked(() => props.block !== undefined);
  const mode = machinePluginMode(nodeId, guestId);
  const page = signal<{ status: "ready"; html: string } | { status: "failed" } | null>(null);
  const abort = new AbortController();
  const channel = createGuestFrameChannel();
  const subscriptions = createGuestFrameSubscriptions();
  const offline = () => isNodeUnreachable(props.mark);
  let sender: ((data: string) => void) | null = null;
  let loaded = false;
  let listening = false;
  let pushed: HostReadyContext | null = null;
  let document = Symbol();
  let retriedAfterOffline = false;
  const close = () => {
    abort.abort();
    subscriptions.clearSubscriptions();
    sender = null;
    channel.attach(null);
  };
  const stopRuntime = subscribeRuntimeEndpointWillChange(({ runtimeKey, previousRuntimeKey }) => {
    if (runtimeKey !== previousRuntimeKey) close();
  });
  cleanup(() => {
    stopRuntime();
    close();
  });
  if (entry) {
    void loadMachineGuestDocument(nodeId, guestId, entry, abort.signal, inBlock ? JSON.stringify([machineGuestReads(nodeId), props.documentKey]) : undefined).then(
      (html) => { if (!abort.signal.aborted) page.set({ status: "ready", html }); },
      () => { if (!abort.signal.aborted) page.set({ status: "failed" }); },
    );
  }
  const currentGuest = () => machineGuestOfMode(mode);
  const isOpen = () => !abort.signal.aborted && sender !== null && props.active && props.ready !== null;
  const isActive = () => {
    const guest = currentGuest();
    return guest !== null && isGuestActive(guest);
  };
  const pushState = () => {
    const ready = props.ready;
    if (!ready || !isOpen()) return;
    const before = pushed;
    pushed = listening ? ready : null;
    if (before && listening && sameExceptSession(before, ready)) channel.post(buildSessionMessage(ready.session));
    else {
      pushGuestHostState(channel.post, listening ? ready : { ...ready, item: null }, ready.directory);
      if (listening && ready.item && !("action" in ready.item)) {
        untracked(() => props.postItem)(ready.item, document, (message, transfer) => channel.post(message, framePortsOf(transfer)));
      }
    }
  };
  effect(pushState);
  const stopEvents = subscribeOpenchamberEvents((event) => {
    if (event.type !== "node-guest-service-event" || event.nodeId !== nodeId || event.guestId !== guestId || !untracked(isOpen)) return;
    channel.post({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: "service-event", payload: { topic: event.topic, data: event.data } });
  });
  cleanup(stopEvents);
  effect(() => {
    if (page()?.status !== "failed") return;
    if (offline()) retriedAfterOffline = true;
    else if (retriedAfterOffline) props.retry();
  });

  return (
    <View class="relative h-full w-full">
      {(() => {
        const current = page();
        if (current?.status !== "ready") {
          const unreachable = inBlock && offline();
          const failed = current?.status === "failed" && !unreachable;
          const waiting = unreachable ? t("chat.chatInput.machines.unavailableShort", { machine: props.mark?.name ?? "" }) : t("common.loading");
          return (
            <View class="h-full flex-row items-center justify-center gap-3 px-6 text-muted-foreground">
              <Text>{failed ? t(inBlock ? "contextPanel.plugin.blockLoadFailed" : "contextPanel.plugin.loadFailed") : waiting}</Text>
              {failed ? <Button variant="outline" size="sm" label={t("terminalView.actions.tryAgain")} onPress={props.retry} /> : null}
            </View>
          );
        }
        return (
          <GuestFrameView
            name={props.name}
            source={{ kind: "document", html: current.html }}
            testID={props.testID}
            class={cx("h-full w-full min-h-0 min-w-0 overflow-hidden", inBlock ? "bg-transparent" : "bg-surface-background", !props.active && "pointer-events-none opacity-0")}
            onError={() => page.set({ status: "failed" })}
            bridge={{
              attach: (next) => {
                if (abort.signal.aborted) return;
                sender = next;
                channel.attach(next);
              },
              onLoad: () => {
                if (loaded) {
                  close();
                  page.set({ status: "failed" });
                  return;
                }
                loaded = true;
                pushState();
              },
              onMessage: (data) => {
                const received = channel.receive(data);
                if (!received) return;
                for (const port of received.ports) port.close();
                const parsed = machineFrameMessageSchema.safeParse(received.data);
                if (!parsed.success || !isOpen()) return;
                const { message, clicked } = parsed.data;
                if (message.type === "hello") {
                  listening = true;
                  pushed = null;
                  document = Symbol();
                  subscriptions.clearSubscriptions();
                  pushState();
                  return;
                }
                const owner = document;
                const isCurrent = () => owner === document && isOpen();
                const post = (message: Parameters<typeof channel.post>[0]) => { if (isCurrent()) channel.post(message); };
                void answerMachineGuest(message, {
                  nodeId,
                  guestId,
                  subscriptions,
                  post,
                  isOpen: isCurrent,
                  isActive,
                  copy: copyTextToClipboard,
                  toast: (request, owner, from) => showGuestToast(request, owner, (key) => t(key), from),
                  directory: () => {
                    const directory = props.ready?.directory;
                    return directory ? nodeDirectoryKey(nodeId, directory) : null;
                  },
                  clicked,
                  answerBlock: props.block?.answer,
                  resize: props.onResize,
                  maySeeSessions: () => guestMay(currentGuest(), "sessions"),
                  showChat: mobile()?.showChat,
                }).then((reply) => { if (reply) post(reply); });
              },
            }}
          />
        );
      })()}
      {offline() && props.active && !inBlock ? (
        <View class="pointer-events-none absolute inset-0 items-center justify-end bg-surface-background/70 p-4">
          <Text class="rounded-md bg-surface-elevated px-3 py-2 text-foreground">
            {t("chat.chatInput.machines.unavailableShort", { machine: props.mark?.name ?? "" })}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
