import { cleanup, effect, signal, Text, untracked, View } from "nsh";

import type { UpdateInfo } from "@/lib/desktop";
import { subscribeRuntimeEndpointChanged } from "@/lib/runtime-switch";
import { shortcutRegistry } from "@/lib/shortcuts/registry";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { DesktopHostSwitcherDialog } from "./desktop-host-switcher";
import type { HostSwitcherComponent } from "./host-switcher-props";
import { DropdownMenu } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { TooltipContent, TooltipView } from "./tooltip";
import { UpdateDialog, type UpdateMessage } from "./update-dialog";

export type DesktopInstance = { label: string; isLocal: boolean };

export type DesktopInstanceMenuProps = {
  class?: string;
  isDesktopShell?: boolean;
  HostSwitcher?: HostSwitcherComponent;
  resolveCurrentInstance?: () => Promise<DesktopInstance>;
  checkRemoteUpdate?: () => Promise<UpdateInfo>;
  toggleShortcutLabel?: string;
  updateMessage?: UpdateMessage;
  testID?: string;
};

const LOCAL_LABEL = "Local";
const INITIAL_CHECK_DELAY_MS = 3000;
const CHECK_INTERVAL_MS = 60 * 60 * 1000;

const sub = (testID: string | undefined, part: string) => (testID ? `${testID}-${part}` : undefined);

export function DesktopInstanceMenu(props: DesktopInstanceMenuProps) {
  return props.isDesktopShell === true ? <DesktopInstanceMenuContent {...props} /> : null;
}

function DesktopInstanceMenuContent(props: DesktopInstanceMenuProps) {
  const open = signal(false);
  const currentLabel = signal(LOCAL_LABEL);
  const isLocal = signal(true);
  const updateDialogOpen = signal(false);
  const updateInfo = signal<UpdateInfo | null>(null);
  const checking = signal(false);
  const updateError = signal<string | null>(null);

  const refreshCurrentInstance = async () => {
    const resolved = await props.resolveCurrentInstance?.().catch(() => null);
    if (!resolved || resolved.isLocal) {
      currentLabel.set(LOCAL_LABEL);
      isLocal.set(true);
      return;
    }
    isLocal.set(false);
    currentLabel.set(resolved.label);
  };

  effect(() => { void refreshCurrentInstance(); });
  cleanup(subscribeRuntimeEndpointChanged(() => void refreshCurrentInstance()));

  const checkRemoteUpdate = async () => {
    if (isLocal() || !props.checkRemoteUpdate) {
      updateInfo.set(null);
      updateError.set(null);
      return;
    }
    checking.set(true);
    updateError.set(null);
    try {
      updateInfo.set(await props.checkRemoteUpdate());
    } catch (error) {
      updateInfo.set(null);
      updateError.set(error instanceof Error ? error.message : t("header.services.remoteUpdate.error"));
    } finally {
      checking.set(false);
    }
  };

  effect(() => {
    isLocal();
    currentLabel();
    updateInfo.set(null);
    updateError.set(null);
    updateDialogOpen.set(false);
  });

  effect(() => {
    if (isLocal()) return;
    currentLabel();
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = (delay: number) => {
      timer = setTimeout(() => {
        if (disposed) return;
        void checkRemoteUpdate().finally(() => {
          if (!disposed) schedule(CHECK_INTERVAL_MS);
        });
      }, delay);
    };
    schedule(INITIAL_CHECK_DELAY_MS);
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  });

  const openRemoteUpdate = () => {
    if (updateInfo()?.available) {
      updateDialogOpen.set(true);
      return;
    }
    void checkRemoteUpdate();
  };

  const Switcher = untracked(() => props.HostSwitcher) ?? DesktopHostSwitcherDialog;
  const setOpen = (next: boolean) => {
    open.set(next);
    if (next) void refreshCurrentInstance();
  };

  cleanup(shortcutRegistry.register("toggle_services_menu", () => {
    if (untracked(open)) {
      open.set(false);
      return;
    }
    const ui = useUIStore.getState();
    if (!ui.isSidebarOpen) ui.setSidebarOpen(true);
    setOpen(true);
  }));

  const status = () => {
    const info = updateInfo();
    if (info?.available) return t("header.services.remoteUpdate.available", { version: info.version || "" });
    if (checking()) return t("header.services.remoteUpdate.checking");
    return updateError() || t("header.services.remoteUpdate.upToDate");
  };

  return (
    <>
      <DropdownMenu
        testID={sub(props.testID, "menu")}
        open={open()}
        onOpenChange={(next) => setOpen(next)}
        side="top"
        align="end"
        contentClass="w-[27rem] max-w-full p-0"
        trigger={(
          <TooltipView
            testID={props.testID}
            role="button"
            focusable
            accessibilityLabel={t("header.services.openWithCurrent", { current: currentLabel() })}
            class={props.class}
            tooltip={(
              <TooltipContent side="top" sideOffset={4}>
                <Text>{t("header.services.tooltip.currentInstance", { current: currentLabel(), toggle: props.toggleShortcutLabel ?? "" })}</Text>
              </TooltipContent>
            )}
          >
            <Icon name="server" class="h-4 w-4 shrink-0" />
            <Text class="truncate text-[13.5px] leading-[20px]">{currentLabel()}</Text>
          </TooltipView>
        )}
      >
        {!isLocal() ? (
          <View testID={sub(props.testID, "remote-update")} class="border-b border-interactive-border px-4 py-2.5">
            <View class="flex-row items-center justify-between gap-3">
              <View class="min-w-0">
                <Text class="text-[13.5px] leading-[20px] font-medium text-foreground">{t("header.services.remoteUpdate.title")}</Text>
                <Text class="text-[12px] leading-[17px] text-muted-foreground">{status()}</Text>
              </View>
              {updateInfo()?.available ? (
                <View
                  testID={sub(props.testID, "remote-update-open")}
                  role="button"
                  focusable
                  onPress={openRemoteUpdate}
                  class="shrink-0 rounded-md bg-primary-base px-3 py-1.5 text-[13.5px] leading-[20px] font-medium text-primary-foreground hover:opacity-90"
                >
                  <Text>{t("header.services.remoteUpdate.actions.open")}</Text>
                </View>
              ) : null}
            </View>
          </View>
        ) : null}
        <Switcher testID={sub(props.testID, "hosts")} embedded open={open()} onOpenChange={(next) => open.set(next)} onHostSwitched={() => open.set(false)} />
      </DropdownMenu>
      {props.updateMessage ? (
        <UpdateDialog
          open={updateDialogOpen()}
          onOpenChange={(next) => updateDialogOpen.set(next)}
          t={props.updateMessage}
          info={updateInfo()}
          downloading={false}
          downloaded={false}
          progress={null}
          error={updateError()}
          onDownload={() => undefined}
          onRestart={() => undefined}
          runtimeType="web"
        />
      ) : null}
    </>
  );
}
