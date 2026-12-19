import { cleanup, effect, signal, Text, untracked, View } from "nsh";
import { EMPTY_GUEST_CONNECTION, type HostReadyContext } from "@openchamber/sdk";
import { guestMessageSchema } from "@openchamber/sdk/schemas";

import { useChatSessionSelection } from "@/components/chat/chatColumnSession";
import { useThemeSystem } from "@/contexts/useThemeSystem";
import { useEffectiveDirectory } from "@/hooks/useEffectiveDirectory";
import { usePageColors } from "@/hooks/usePageColors";
import { copyTextToClipboard } from "@/lib/clipboard";
import { useTabletLayout } from "@/lib/device";
import { guestMay, isGuestActive } from "@/lib/guests/capabilities";
import { createGuestFrameSubscriptions } from "@/lib/guests/frame-subscriptions";
import { guestSessionModelId, pushGuestHostState, toGuestSessionSnapshot } from "@/lib/guests/host-bridge";
import { answerMachineGuest } from "@/lib/guests/machine-bridge";
import { loadMachineGuestDocument } from "@/lib/guests/machine-client";
import { machineGuestOfMode, useMachineGuest } from "@/lib/guests/machine-store";
import { useI18n } from "@/lib/i18n/useI18n";
import { machinePathOf, nodeDirectoryKey, nodeIdOfLocation } from "@/lib/locations/location";
import { isNodeUnreachable, useNodeMark } from "@/lib/locations/nodes-store";
import { getRuntimeKey, subscribeRuntimeEndpointWillChange } from "@/lib/runtime-switch";
import { isMobileSurfaceRuntime } from "@/lib/runtimeSurface";
import { machinePluginMode } from "@/lib/surfaces/modes";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useSessionStatus } from "@/sync/sync-context";

import { createGuestFrameChannel } from "../../host/guest-frame-channel";
import { t } from "../../lib/i18n";
import { useHook } from "../../state/hooks/use-hook";
import { Button } from "../../ui/button";
import { cx } from "../../ui/class-names";
import { GuestFrameView } from "../../ui/guest-frame-view";
import { guestHostDevice, guestHostTheme } from "./ready-context";
import { showGuestToast } from "./toast";

type MachineGuestPaneProps = { nodeId: string; guestId: string; active: boolean; testID?: string };

function useMachineGuestContext(nodeId: string, guestId: string) {
  const guest = useMachineGuest(nodeId, guestId);
  const mark = useNodeMark(nodeId);
  const { currentTheme } = useThemeSystem();
  const colors = usePageColors();
  const tablet = useTabletLayout().enabled;
  const { locale } = useI18n();
  const folder = useEffectiveDirectory() ?? null;
  const { sessionId } = useChatSessionSelection();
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
    surface: "panel",
    connection: EMPTY_GUEST_CONNECTION,
    settings: {},
    item: null,
    features: {},
  } : null;
  return { guest, mark, ready };
}

export function MachineGuestPane(props: MachineGuestPaneProps) {
  const useContext = () => useMachineGuestContext(props.nodeId, props.guestId);
  const context = useHook(useContext);
  const attempt = signal(0);
  const retry = () => attempt.update((value) => value + 1);

  return (
    <Each of={[{
      key: JSON.stringify([getRuntimeKey(), props.nodeId, props.guestId, context().guest?.entry, context().guest?.version, context().guest?.revision, attempt()]),
      guest: context().guest,
    }]} key={(instance) => instance.key}>
      {(instance) => {
        const { guest } = untracked(instance);
        return <MachineFrame
          nodeId={props.nodeId}
          guestId={props.guestId}
          name={guest?.name ?? ""}
          entry={guest?.entry ?? null}
          active={props.active}
          ready={context().ready}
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
  mark: ReturnType<typeof useNodeMark>;
  ready: HostReadyContext | null;
  retry: () => void;
}) {
  const { nodeId, guestId, entry } = props;
  const mode = machinePluginMode(nodeId, guestId);
  const page = signal<{ status: "ready"; html: string } | { status: "failed" } | null>(null);
  const abort = new AbortController();
  const channel = createGuestFrameChannel();
  const subscriptions = createGuestFrameSubscriptions();
  const offline = () => isNodeUnreachable(props.mark);
  let sender: ((data: string) => void) | null = null;
  let loaded = false;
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
    void loadMachineGuestDocument(nodeId, guestId, entry, abort.signal).then(
      (html) => { if (!abort.signal.aborted) page.set({ status: "ready", html }); },
      () => { if (!abort.signal.aborted) page.set({ status: "failed" }); },
    );
  }
  const currentGuest = () => machineGuestOfMode(mode);
  const isOpen = () => {
    if (abort.signal.aborted || sender === null || !props.active || props.ready === null) return false;
    const guest = currentGuest();
    return guest !== null && isGuestActive(guest);
  };
  const pushState = () => {
    const ready = props.ready;
    if (ready && isOpen()) pushGuestHostState(channel.post, ready, ready.directory);
  };
  effect(pushState);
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
          const failed = current?.status === "failed";
          return (
            <View class="h-full flex-row items-center justify-center gap-3 px-6 text-muted-foreground">
              <Text>{t(failed ? "contextPanel.plugin.loadFailed" : "common.loading")}</Text>
              {failed ? <Button variant="outline" size="sm" label={t("terminalView.actions.tryAgain")} onPress={props.retry} /> : null}
            </View>
          );
        }
        return (
          <GuestFrameView
            name={props.name}
            source={{ kind: "document", html: current.html }}
            testID={props.testID}
            class={cx("h-full w-full min-h-0 min-w-0 overflow-hidden bg-surface-background", !props.active && "pointer-events-none opacity-0")}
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
                const parsed = guestMessageSchema.safeParse(received.data);
                if (!parsed.success || !isOpen()) return;
                if (parsed.data.type === "hello") {
                  document = Symbol();
                  subscriptions.clearSubscriptions();
                  pushState();
                  return;
                }
                const owner = document;
                const isCurrent = () => owner === document && isOpen();
                const post = (message: Parameters<typeof channel.post>[0]) => { if (isCurrent()) channel.post(message); };
                void answerMachineGuest(parsed.data, {
                  nodeId,
                  guestId,
                  subscriptions,
                  post,
                  isOpen: isCurrent,
                  isActive: isCurrent,
                  copy: copyTextToClipboard,
                  toast: (request, owner, from) => showGuestToast(request, owner, (key) => t(key), from),
                  directory: () => {
                    const directory = props.ready?.directory;
                    return directory ? nodeDirectoryKey(nodeId, directory) : null;
                  },
                  clicked: false,
                  maySeeSessions: () => guestMay(currentGuest(), "sessions"),
                }).then((reply) => { if (reply) post(reply); });
              },
            }}
          />
        );
      })()}
      {offline() && props.active ? (
        <View class="pointer-events-none absolute inset-0 items-center justify-end bg-surface-background/70 p-4">
          <Text class="rounded-md bg-surface-elevated px-3 py-2 text-foreground">
            {t("chat.chatInput.machines.unavailableShort", { machine: props.mark?.name ?? "" })}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
