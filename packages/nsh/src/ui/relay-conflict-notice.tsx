import { cleanup, effect, signal, Text, View } from "nsh";

import type { ClientAuthAPI } from "@/lib/api/types";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { useConfirmDialog } from "./confirm-dialog";
import { Icon } from "./icon";
import { toast } from "./toast";

export type RelayConflictNoticeProps = {
  clientAuth: ClientAuthAPI;
  testID?: string;
};

const STATUS_POLL_MS = 30_000;

export function RelayConflictNotice(props: RelayConflictNoticeProps) {
  const conflict = signal(false);
  const busy = signal(false);
  const id = props.testID;
  const part = (name: string) => id ? `${id}-${name}` : undefined;
  const { confirm, dialog } = useConfirmDialog(undefined, part("confirm"));

  effect(() => {
    const clientAuth = props.clientAuth;
    let cancelled = false;
    const load = async () => {
      try {
        const status = await clientAuth.getRelayHostStatus();
        if (!cancelled) conflict.set(status.identityConflict);
      } catch {
        return;
      }
    };
    void load();
    const timer = setInterval(() => void load(), STATUS_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  });

  let mounted = true;
  cleanup(() => { mounted = false; });

  const separate = async () => {
    if (busy()) return;
    const clientAuth = props.clientAuth;
    const confirmed = await confirm({
      title: t("settings.remoteInstances.clientAuth.relayConflict.confirmTitle"),
      message: t("settings.remoteInstances.clientAuth.relayConflict.confirmMessage", {
        action: t("settings.machines.devices.connectComputer"),
      }),
      action: t("settings.remoteInstances.clientAuth.relayConflict.confirmAction"),
      decline: t("dialog.common.actions.cancel"),
    });
    if (!confirmed || !mounted || clientAuth !== props.clientAuth) return;
    busy.set(true);
    try {
      const status = await clientAuth.resetRelayIdentity();
      if (!mounted || clientAuth !== props.clientAuth) return;
      conflict.set(status.identityConflict);
      toast.success(t("settings.remoteInstances.clientAuth.relayConflict.toast.success"));
    } catch {
      if (mounted && clientAuth === props.clientAuth) {
        toast.error(t("settings.remoteInstances.clientAuth.relayConflict.toast.failed"));
      }
    } finally {
      if (mounted) busy.set(false);
    }
  };

  return (
    <>
      {conflict() ? (
        <View testID={id} class="w-full max-w-[40rem] flex-row items-start gap-3 rounded-lg bg-status-warning/10 p-3 antialiased">
          <Icon name="error-warning" testID={part("icon")} class="mt-0.5 size-4 shrink-0 text-status-warning" />
          <View class="min-w-0 flex-1 items-start gap-1">
            <Text class="self-stretch text-start text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">
              {t("settings.remoteInstances.clientAuth.relayConflict.title")}
            </Text>
            <Text class="self-stretch text-start text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
              {t("settings.remoteInstances.clientAuth.relayConflict.description")}
            </Text>
            <Button
              testID={part("action")}
              size="xs"
              variant="outline"
              class="mt-1.5 focus-visible:bg-btn-outline-bg-hover"
              disabled={busy()}
              onPress={() => void separate()}
              label={t("settings.remoteInstances.clientAuth.relayConflict.action")}
            />
          </View>
        </View>
      ) : null}
      {dialog}
    </>
  );
}
