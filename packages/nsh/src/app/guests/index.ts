import { LocalMessageChannel } from "../../host/guest-frame-channel";
import { useHook } from "../../state/hooks/use-hook";
import type { PluginPaneConnection, PluginPaneProps } from "../../ui/plugin-pane";
import { setPluginPaneHost } from "../../ui/plugin-pane-host";
import { useGuestFrameHost } from "./use-guest-frame-host";

export { GuestPane } from "./guest-pane";

export function usePluginPaneConnection(props: PluginPaneProps): PluginPaneConnection {
  const useHosted = () =>
    useGuestFrameHost({
      mode: props.mode,
      surface: props.surface,
      item: props.item,
      panelOpen: props.panelOpen,
      headless: props.headless,
      backgroundAction: props.backgroundAction,
      onDismiss: props.onDismiss,
      onAttach: props.onAttach,
      onSessionStarted: props.onSessionStarted,
      block: props.block,
      onResize: props.onResize,
      onStatusControls: props.onStatusControls,
      statusDirectory: props.statusDirectory,
      fileEditor: props.fileEditor,
      pinnedDirectory: props.pinnedDirectory,
      pinnedSessionId: props.pinnedSessionId,
      popover: props.popover,
      isActive: props.isActive,
      onPopoverClosed: props.onPopoverClosed,
      onPopoverActivity: props.onPopoverActivity,
    });
  const host = useHook(useHosted);
  return {
    frame: () => {
      const current = host();
      return { src: current.src, srcDoc: current.srcDoc, instanceKey: current.instanceKey, status: current.status, retry: current.retry };
    },
    guestActive: () => host().guestActive,
    bridge: {
      attach: (send) => host().attach(send),
      onLoad: () => host().onLoad(),
      onLeft: () => host().onLeft(),
      onMessage: (data) => host().onMessage(data),
    },
  };
}

export function installPluginPaneHost(): void {
  if (!("MessageChannel" in globalThis)) {
    Object.defineProperty(globalThis, "MessageChannel", { value: LocalMessageChannel, configurable: true, writable: true });
  }
  setPluginPaneHost(usePluginPaneConnection);
}
