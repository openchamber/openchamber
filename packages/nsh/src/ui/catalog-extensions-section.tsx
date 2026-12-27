import { computed, Image, signal, Text, View } from "nsh";

import { errorToastKey, updateErrorToastKey } from "@/components/sections/extensions/extensionToasts";
import {
  CATALOG_EXTENSIONS,
  getCatalogExtensionState,
  type CatalogExtensionDefinition,
  type CatalogExtensionState,
} from "@/components/sections/integrations/catalogExtensions";
import type { installGuest, uninstallGuest } from "@/lib/guests/install";
import { useGuestsStore } from "@/lib/guests/store";
import type { InstalledGuest } from "@/lib/guests/types";
import type { updateGuest } from "@/lib/guests/updates";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useUIStore } from "@/stores/useUIStore";

import { openUrl } from "../host/open-url";
import { t, translate } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { FileTypeIcon } from "./file-type-icon";
import { Icon } from "./icon";
import { icons } from "./icons";
import { IntegrationCatalogCard, type IntegrationCatalogStatusTone } from "./integration-catalog-card";
import { SettingsSection } from "./settings-section";
import { toast } from "./toast";

type PendingAction = "install" | "update" | "enable" | "remove";
type CardStatus = { status: string; tone: IntegrationCatalogStatusTone };

export type CatalogExtensionActions = {
  loadCatalog: () => Promise<void>;
  install: (gitUrl: string) => ReturnType<typeof installGuest>;
  update: (guestId: string) => ReturnType<typeof updateGuest>;
  setEnabled: (guestId: string, enabled: boolean) => Promise<boolean>;
  uninstall: (guestId: string) => ReturnType<typeof uninstallGuest>;
  closeTabs: (guestId: string) => void;
  needsApproval: (guest: InstalledGuest) => boolean;
};

export type CatalogExtensionsSectionProps = {
  extensionActions?: CatalogExtensionActions;
  mobileSurface?: boolean;
  testID?: string;
};

const iconSources = new Map(Object.entries(icons));

export function CatalogExtensionsSection(props: CatalogExtensionsSectionProps) {
  const guests = select(useGuestsStore, (state) => state.guests);
  const catalogStatus = select(useGuestsStore, (state) => state.status);
  const pending = signal<{ guestId: string; action: PendingAction } | null>(null);
  const openIds = signal<ReadonlySet<string>>(new Set());
  const removeTarget = signal<CatalogExtensionDefinition | null>(null);
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  void props.extensionActions?.loadCatalog();

  const openExtensionsPage = () => useUIStore.getState().requestSettingsJump("extensions");

  const run = async (definition: CatalogExtensionDefinition, action: PendingAction, perform: () => Promise<void>) => {
    const runtimeKey = getRuntimeKey();
    pending.set({ guestId: definition.guestId, action });
    try {
      await perform();
      if (getRuntimeKey() === runtimeKey) await props.extensionActions?.loadCatalog();
    } finally {
      pending.set(null);
    }
  };

  const nameOf = (definition: CatalogExtensionDefinition) => translate(definition.nameKey);

  const install = (definition: CatalogExtensionDefinition) => run(definition, "install", async () => {
    const actions = props.extensionActions;
    if (!actions) return;
    const result = await actions.install(definition.gitUrl);
    if (!result.ok) {
      toast.error(result.code === "host-too-old" && result.required
        ? t("settings.extensions.toast.hostTooOld", { version: result.required })
        : translate(errorToastKey(result.code)));
      return;
    }
    toast.success(t("settings.integrations.thirdParty.toast.installed", { name: nameOf(definition) }));
    if (actions.needsApproval(result.guest)) openExtensionsPage();
  });

  const update = (definition: CatalogExtensionDefinition) => run(definition, "update", async () => {
    const actions = props.extensionActions;
    if (!actions) return;
    const result = await actions.update(definition.guestId);
    if (!result.ok) {
      toast.error(result.code === "host-too-old" && result.required
        ? t("settings.extensions.toast.hostTooOld", { version: result.required })
        : translate(updateErrorToastKey(result.code)));
      return;
    }
    actions.closeTabs(definition.guestId);
    toast.success(t("settings.integrations.thirdParty.toast.updated", { name: nameOf(definition) }));
    if (actions.needsApproval(result.guest)) openExtensionsPage();
  });

  const enable = (definition: CatalogExtensionDefinition) => run(definition, "enable", async () => {
    const actions = props.extensionActions;
    if (!actions) return;
    if (!(await actions.setEnabled(definition.guestId, true))) {
      toast.error(t("settings.integrations.extensionCatalog.toast.enableFailed", { name: nameOf(definition) }));
      return;
    }
    toast.success(t("settings.integrations.extensionCatalog.toast.enabled", { name: nameOf(definition) }));
  });

  const remove = async () => {
    const definition = removeTarget();
    if (!definition) return;
    removeTarget.set(null);
    await run(definition, "remove", async () => {
      const actions = props.extensionActions;
      if (!actions) return;
      const result = await actions.uninstall(definition.guestId);
      if (!result.ok) {
        toast.error(t("settings.integrations.thirdParty.toast.actionFailed"));
        return;
      }
      actions.closeTabs(definition.guestId);
      toast.success(t("settings.integrations.thirdParty.toast.removed", { name: nameOf(definition) }));
    });
  };

  const describeState = (state: CatalogExtensionState): CardStatus => {
    switch (state.kind) {
      case "not-installed":
        return { status: t("settings.integrations.thirdParty.status.notInstalled"), tone: "neutral" };
      case "blocked":
        return { status: t("settings.extensions.status.enterpriseBlocked"), tone: "warning" };
      case "needs-approval":
        return { status: t("settings.integrations.extensionCatalog.status.needsApproval"), tone: "warning" };
      case "paused":
        return { status: t("settings.integrations.extensionCatalog.status.paused"), tone: "neutral" };
      case "update-available":
        return { status: t("settings.integrations.thirdParty.status.updateAvailable", { version: state.version }), tone: "warning" };
      case "installed":
        return {
          status: state.guest.version
            ? t("settings.integrations.thirdParty.status.installedVersion", { version: state.guest.version })
            : t("settings.integrations.thirdParty.status.installed"),
          tone: "success",
        };
    }
  };

  const primaryAction = (kind: CatalogExtensionState["kind"], definition: CatalogExtensionDefinition) => {
    switch (kind) {
      case "not-installed":
        return { key: "install", label: t("settings.integrations.thirdParty.actions.install"), onPress: () => void install(definition), variant: "default" as const };
      case "update-available":
        return { key: "update", label: t("settings.integrations.thirdParty.actions.update"), onPress: () => void update(definition), variant: "default" as const };
      case "paused":
        return { key: "enable", label: t("settings.integrations.extensionCatalog.actions.enable"), onPress: () => void enable(definition), variant: "default" as const };
      case "needs-approval":
      case "blocked":
        return { key: "manage", label: t("settings.integrations.extensionCatalog.actions.manage"), onPress: openExtensionsPage, variant: "outline" as const };
      case "installed":
        return null;
    }
  };

  const card = (definition: CatalogExtensionDefinition) => {
    const state = computed(() => getCatalogExtensionState(guests(), definition));
    const loading = () => catalogStatus() === "idle" || catalogStatus() === "loading";
    const described = computed(() => loading() ? { status: t("common.loading"), tone: "neutral" as const } : describeState(state()));
    const busy = () => pending()?.guestId === definition.guestId || loading();
    const id = definition.guestId;
    const kind = computed(() => state().kind);
    const primary = computed(() => primaryAction(kind(), definition));
    return (
      <IntegrationCatalogCard
        testID={part(id)}
        settingsItem={`integrations.extensions.${id}`}
        logo={definition.logo.kind === "file-type"
          ? <FileTypeIcon filePath={definition.logo.fileName} class="size-5" />
          : <Image src={iconSources.get(definition.logo.name)} accessibilityElementsHidden class="size-5 text-foreground tint-current" />}
        name={nameOf(definition)}
        description={translate(definition.descriptionKey)}
        status={described().status}
        statusTone={described().tone}
        open={openIds().has(id)}
        onOpenChange={(next: boolean) => {
          const ids = new Set(openIds());
          if (next) ids.add(id);
          else ids.delete(id);
          openIds.set(ids);
        }}
      >
        <View class="flex-row flex-wrap items-center gap-2">
          <Each of={[primary()].filter((action) => action !== null)} key={(action) => action.key}>{(action) => (
            <Button testID={part(`${id}-${action().key}`)} size="sm" variant={action().variant} onPress={() => action().onPress()} disabled={busy()}>
              <If when={busy()}><Icon name="loader-4" class="size-3.5 animate-spin" /></If>
              <Text>{action().label}</Text>
            </Button>
          )}</Each>
          <Button testID={part(`${id}-docs`)} size="sm" variant="secondary" onPress={() => void openUrl(definition.homepage)}>
            <Icon name="external-link" class="size-3.5" />
            <Text>{t("settings.integrations.thirdParty.actions.docs")}</Text>
          </Button>
          <If when={kind() !== "not-installed"}>
            <Button testID={part(`${id}-remove`)} size="sm" variant="destructive" onPress={() => removeTarget.set(definition)} disabled={busy()}>
              <Icon name="delete-bin" class="size-3.5" />
              <Text>{t("settings.integrations.thirdParty.actions.remove")}</Text>
            </Button>
          </If>
        </View>
      </IntegrationCatalogCard>
    );
  };

  const removeName = () => {
    const target = removeTarget();
    return target ? nameOf(target) : "";
  };

  return (
    <If when={catalogStatus() !== "unsupported" && !props.mobileSurface}>
      <SettingsSection
        testID={props.testID}
        title={t("settings.integrations.extensionCatalog.title")}
        info={t("settings.integrations.extensionCatalog.info")}
        settingsItem="integrations.extensions"
        contentClass="gap-3"
      >
        {CATALOG_EXTENSIONS.map(card)}
      </SettingsSection>
      <Dialog open={removeTarget() !== null} onOpenChange={(next) => { if (!next) removeTarget.set(null); }}>
        <DialogContent testID={part("remove-dialog")} class="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("settings.integrations.extensionCatalog.dialog.remove.title")}</DialogTitle>
            <DialogDescription>
              {t("settings.integrations.extensionCatalog.dialog.remove.description", { name: removeName() })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button testID={part("remove-cancel")} size="sm" variant="ghost" onPress={() => removeTarget.set(null)} label={t("settings.common.actions.cancel")} />
            <Button testID={part("remove-confirm")} size="sm" variant="destructive" onPress={() => void remove()} label={t("settings.integrations.thirdParty.actions.remove")} />
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </If>
  );
}
