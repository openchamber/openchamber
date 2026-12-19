import { signal, View } from "nsh";
import type { JSX } from "nsh";

import { removeProviderCredentials } from "@/components/sections/providers/provider-key-writes";
import { checkMachineProviderRemoval, removeProviderFromConfig } from "@/components/sections/providers/providerSource";
import type { ProviderSources } from "@/components/sections/providers/providerSource";
import { writeMachineProviderIcon } from "@/lib/customProviderIcons";
import { providerLogoUploadSupported, removeProviderLogo } from "@/lib/customProviderLogos";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { loadIntegrationCatalog } from "@/lib/opencode/integration-catalog";
import { updateDesktopSettings } from "@/lib/persistence";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { captureRuntimeInstance } from "../state/runtime-switch";
import { Button } from "./button";
import { useConfirmDialog } from "./confirm-dialog";
import { toast } from "./toast";
import { TooltipContent } from "./tooltip";

export type ProviderRemoval = {
  nodeIdOfLocation: (directory: string) => string | null;
  checkMachineProviderRemoval: (providerId: string, directory: string, failureMessage: string) => Promise<void>;
  removeLocalProviderCredentials: (directory: string | null, providerId: string, isCurrent: () => boolean) => Promise<void>;
  removeProviderFromConfig: (providerId: string, directory: string | null, failureMessage: string) => Promise<boolean>;
  removeProviderLogo: (providerId: string, directory: string) => Promise<void>;
  clearMachineProviderIcon: (directory: string, providerId: string) => Promise<void>;
  clearLocalProviderAppearance: (providerId: string) => Promise<void>;
};

export type ProviderPageActionsProps = {
  providerId: string;
  providerName: string;
  removableFrom: ProviderSources | null;
  directory: string | null;
  onEdit: (() => void) | null;
  onDisable: (() => void) | null;
  toggleLockReason?: string;
  onRemoveSettled: (removed: boolean) => void;
  providerRemoval?: ProviderRemoval;
  testID?: string;
};

async function clearLocalProviderAppearance(providerId: string): Promise<void> {
  const ui = useUIStore.getState();
  if (ui.customProviderIcons[providerId]) {
    const icons = { ...ui.customProviderIcons };
    delete icons[providerId];
    await updateDesktopSettings({ customProviderIcons: icons });
    ui.setCustomProviderIcon(providerId, null);
  }
  if (ui.customProviderLogos[providerId] && providerLogoUploadSupported()) {
    await removeProviderLogo(providerId);
    ui.setCustomProviderLogo(providerId, null);
  }
}

const PROVIDER_REMOVAL: ProviderRemoval = {
  nodeIdOfLocation,
  checkMachineProviderRemoval,
  removeLocalProviderCredentials: async (directory, providerId, isCurrent) => {
    const { integrations } = await loadIntegrationCatalog(directory);
    if (isCurrent()) await removeProviderCredentials(directory, integrations, providerId);
  },
  removeProviderFromConfig,
  removeProviderLogo,
  clearMachineProviderIcon: async (directory, providerId) => {
    await writeMachineProviderIcon(directory, providerId, null);
  },
  clearLocalProviderAppearance,
};

function ProviderActionHint(props: { text: string; children: JSX.Element }) {
  return (
    <View class="shrink-0" tooltip={<TooltipContent side="bottom" sideOffset={6}>{props.text}</TooltipContent>}>
      {props.children}
    </View>
  );
}

const ACTION_CLASS = "font-normal focus-visible:bg-btn-outline-bg-hover";

export function ProviderPageActions(props: ProviderPageActionsProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const { confirm, dialog } = useConfirmDialog({
    get cancel() { return t("dialog.common.actions.cancel"); },
  }, id("confirm"));
  const removing = signal(false);

  const remove = async () => {
    const { providerId, providerName, directory, removableFrom, onRemoveSettled } = props;
    const providerRemoval = props.providerRemoval ?? PROVIDER_REMOVAL;
    if (!removableFrom || removing()) return;

    const current = captureRuntimeInstance();
    const machine = directory && providerRemoval.nodeIdOfLocation(directory);
    const checkoutOnly = machine && !directory?.endsWith("@settings");
    const { custom, project, user } = removableFrom;
    const files = (checkoutOnly ? [project] : [custom, project, user])
      .flatMap((source) => source?.exists && source.path ? [source.path] : []);
    const confirmed = await confirm({
      title: t("settings.providers.remove.confirm.title", { provider: providerName }),
      message: t("settings.providers.remove.confirm.message", { files: files.join("\n") }),
      action: t("settings.providers.remove.confirm.action"),
      destructive: true,
    });
    if (!confirmed || !current()) return;

    removing.set(true);
    let removed = false;
    const failure = t("settings.providers.remove.toast.failed", { provider: providerName });
    try {
      if (machine && directory) {
        await providerRemoval.checkMachineProviderRemoval(providerId, directory, failure);
      } else {
        await providerRemoval.removeLocalProviderCredentials(directory, providerId, current);
      }
      if (!current()) return;
      removed = await providerRemoval.removeProviderFromConfig(providerId, directory, failure);
      if (!removed) {
        toast.error(t("settings.providers.remove.toast.notInConfig", { provider: providerName }));
        return;
      }
      if (!current()) return;

      const success = t("settings.providers.remove.toast.removed", { provider: providerName });
      if (machine && directory && !checkoutOnly) {
        const cleanup = await Promise.allSettled([
          providerRemoval.removeProviderLogo(providerId, directory),
          providerRemoval.clearMachineProviderIcon(directory, providerId),
        ]);
        const labels = [t("settings.providers.page.logo.title"), t("settings.providers.page.custom.field.icon.label")];
        const failed = labels.filter((_, index) => cleanup[index].status === "rejected");
        if (failed.length) throw new Error(`${success}: ${failed.join(", ")}`);
      } else if (!machine) {
        try {
          await providerRemoval.clearLocalProviderAppearance(providerId);
        } catch (error) {
          console.warn("[providers] could not clear the removed provider's icon or logo:", error);
        }
      }
      toast.success(success);
    } catch (error) {
      console.error("Failed to remove provider:", error);
      toast.error(error instanceof Error && error.message ? error.message : failure);
    } finally {
      removing.set(false);
      onRemoveSettled(removed);
    }
  };

  return (
    <View testID={props.testID} class="flex-row items-center gap-1">
      {props.onEdit ? (
        <Button testID={id("edit")} variant="outline" size="xs" class={ACTION_CLASS}
          label={t("settings.providers.page.actions.edit")} onPress={props.onEdit} />
      ) : null}
      {props.onDisable ? (
        <ProviderActionHint text={props.toggleLockReason ?? t("settings.providers.disabled.disableHint")}>
          <Button testID={id("disable")} variant="outline" size="xs" class={ACTION_CLASS}
            label={t("settings.providers.disabled.disable")} disabled={Boolean(props.toggleLockReason)} onPress={props.onDisable} />
        </ProviderActionHint>
      ) : null}
      {props.removableFrom ? (
        <ProviderActionHint text={t("settings.providers.remove.hint")}>
          <Button testID={id("remove")} variant="outline" size="xs" class={ACTION_CLASS}
            label={t("settings.providers.remove.action")} disabled={removing()} onPress={() => void remove()} />
        </ProviderActionHint>
      ) : null}
      {dialog}
    </View>
  );
}
