import { Text, View, computed, effect, signal, untracked } from "nsh";
import type { JSX } from "nsh";
import type { PublicSocketBinding } from "@openchamber/sdk";

import type { OpenCodePluginNotice } from "@/lib/guests/opencode-plugin";
import { guestPackageIconSrc, resolveGuestIconName } from "@/lib/guests/icon";
import { SESSION_EVENT_LABEL_KEYS } from "@/lib/guests/session-event-labels";
import { getGuestSourceUrl } from "@/lib/guests/source-url";
import { useGuestsStore } from "@/lib/guests/store";
import type { GuestSource, InstalledGuest, UnreadableGuest } from "@/lib/guests/types";
import type { I18nKey } from "@/lib/i18n";

import { t, translate } from "../lib/i18n";
import { Button } from "./button";
import { ExtensionFoldersSection } from "./extension-folders-field";
import { ExtensionProviderPermissions } from "./extension-provider-permissions";
import type { ExtensionsPageProps } from "./extensions-page";
import { GuestIcon } from "./guest-rail-icon";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { OpenCodePluginBanner } from "./open-code-plugin-banner";
import { SettingsBackButton, SettingsCard, SettingsCardChip, SettingsCardPill, type SettingsCardAction, type SettingsCardTone } from "./settings-cards";
import { SettingsPageLayout } from "./settings-page-layout";
import { SETTINGS_HELPER_CLASS, SETTINGS_ICON_BUTTON_CLASS, SettingsFieldRow, SettingsSection } from "./settings-section";
import { toast } from "./toast";

const sourceKey = (source?: GuestSource): I18nKey => {
  if (source === "path") return "settings.extensions.source.path";
  if (source === "zip") return "settings.extensions.source.zip";
  if (source === "git") return "settings.extensions.source.git";
  return "settings.extensions.source.bundled";
};

const servicePermissionList = (guest: InstalledGuest): string => {
  const bindings = guest.service?.socketBindings ?? [];
  const socketParts = bindings.map((binding) => (binding.resolved ? `${binding.id}=${binding.resolved}` : `${binding.id}?`));
  const legacySockets = (guest.service?.permissions?.sockets ?? []).filter((id) => !bindings.some((binding) => binding.id === id));
  return [...socketParts, ...legacySockets, ...(guest.service?.permissions?.exec ?? [])].join(", ");
};

const extensionMeta = (guest: InstalledGuest): string => [
  guest.source === "bundled" ? null : translate(sourceKey(guest.source)),
  guest.version ? `v${guest.version}` : null,
  guest.entry ? null : t("settings.extensions.source.noPanel"),
].filter(Boolean).join(" · ");

export type ExtensionHandlers = {
  busy: boolean;
  onReview: (guest: InstalledGuest) => void;
  onRemove: (id: string, name: string) => Promise<void>;
  onSetEnabled: (id: string, name: string, enabled: boolean) => Promise<void>;
  onUpdate: (guest: InstalledGuest) => Promise<void>;
};

export type ExtensionPageContext = ExtensionsPageProps & { needsApproval: (guest: InstalledGuest) => boolean; open: (url: string) => void };

const extensionState = (guest: InstalledGuest, context: ExtensionPageContext) => {
  const enabled = guest.enabled !== false;
  const enterpriseBlocked = (guest.enterpriseBlocked?.length ?? 0) > 0;
  const needsApproval = !enterpriseBlocked && context.needsApproval(guest);
  const statusKey: I18nKey = enterpriseBlocked
    ? "settings.extensions.status.enterpriseBlocked"
    : needsApproval
      ? "settings.extensions.status.needsApproval"
      : enabled ? "settings.extensions.status.enabled" : "settings.extensions.status.disabled";
  const statusTone: SettingsCardTone = enterpriseBlocked || needsApproval ? "warning" : enabled ? "success" : "neutral";
  return {
    enabled,
    enterpriseBlocked,
    needsApproval,
    builtIn: guest.source === "bundled",
    canRemove: Boolean(guest.source && guest.source !== "bundled"),
    sourceUrl: getGuestSourceUrl(guest),
    update: guest.source === "git" ? guest.update : undefined,
    statusKey,
    statusTone,
  };
};

const iconSrcOf = (guest: InstalledGuest, context: ExtensionPageContext) => (
  context.authenticatedAsset ? guestPackageIconSrc(guest.id, guest.icon, context.authenticatedAsset) ?? undefined : undefined
);

function SocketOverrideRow(props: { guest: InstalledGuest; binding: PublicSocketBinding; busy: boolean; context: ExtensionPageContext; onSaved: () => Promise<void>; testID?: string }) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const value = signal(props.binding.override ?? props.binding.resolved ?? "");
  const saving = signal(false);
  const editing = signal(!props.binding.resolved);
  const stored = computed(() => props.binding.override ?? props.binding.resolved ?? "");
  const unresolved = computed(() => !props.binding.resolved);
  effect(() => {
    const next = stored();
    const missing = unresolved();
    untracked(() => {
      value.set(next);
      if (missing) editing.set(true);
    });
  });
  const save = async (next: string | null) => {
    const { guest } = props;
    saving.set(true);
    const ok = await (props.context.guestService?.setGuestServiceSocketPath(guest.id, props.binding.id, next) ?? Promise.resolve(false));
    saving.set(false);
    if (!ok) {
      toast.error(t("settings.extensions.toast.socketSaveFailed"));
      return;
    }
    toast.success(t("settings.extensions.toast.socketSaved", { name: guest.name }));
    editing.set(false);
    await props.onSaved();
  };
  const cancel = () => {
    value.set(props.binding.override ?? props.binding.resolved ?? "");
    if (props.binding.resolved) editing.set(false);
  };
  const off = () => props.busy || saving();
  return (
    <View testID={props.testID} class="gap-1">
      <If when={editing()}>
        <View class="min-w-0 flex-row items-center gap-1">
          <Input
            testID={id("path")}
            value={value()}
            onChange={(next) => value.set(next)}
            placeholder={t("settings.extensions.service.socket.path", { id: props.binding.id })}
            label={t("settings.extensions.service.socket.path.aria", { id: props.binding.id })}
            class="h-8 min-w-0 flex-1 rounded-md px-3"
            disabled={off()}
            autoFocus
          />
          <Button testID={id("save")} variant="ghost" size="xs" disabled={off()} accessibilityLabel={t("settings.extensions.service.socket.save.aria", { id: props.binding.id })} label={t("settings.extensions.service.socket.save")} onPress={() => void save(untracked(value).trim() || null)} />
          <If when={props.binding.override}>
            <Button testID={id("clear")} variant="ghost" size="xs" disabled={off()} accessibilityLabel={t("settings.extensions.service.socket.clear.aria", { id: props.binding.id })} label={t("settings.extensions.service.socket.clear")} onPress={() => void save(null)} />
          </If>
          <If when={props.binding.resolved}>
            <Button testID={id("cancel")} variant="ghost" size="xs" disabled={off()} accessibilityLabel={t("settings.extensions.service.socket.cancel.aria", { id: props.binding.id })} label={t("settings.extensions.service.socket.cancel")} onPress={cancel} />
          </If>
        </View>
      </If>
      <If when={!editing()}>
        <View class="min-w-0 flex-row items-center gap-1">
          <Text testID={id("resolved")} class="min-w-0 flex-1 truncate text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
            {props.binding.resolved
              ? t("settings.extensions.service.socket.resolved", { path: props.binding.resolved })
              : t("settings.extensions.service.socket.unresolved")}
          </Text>
          <Button testID={id("edit")} variant="ghost" size="icon" class={SETTINGS_ICON_BUTTON_CLASS} disabled={off()} accessibilityLabel={t("settings.extensions.service.socket.edit.aria", { id: props.binding.id })} onPress={() => editing.set(true)}>
            <Icon name="pencil" class="size-4" />
          </Button>
        </View>
      </If>
    </View>
  );
}

export function ExtensionCard(props: ExtensionHandlers & { guest: InstalledGuest; context: ExtensionPageContext; onOpen: () => void; testID?: string }) {
  const state = () => extensionState(props.guest, props.context);
  const actions = (): SettingsCardAction[] => {
    if (props.busy) return [];
    const current = state();
    const guest = props.guest;
    const list: SettingsCardAction[] = [];
    if (current.update) list.push({ label: t("settings.extensions.update.action"), icon: "arrow-up-s", onSelect: () => void props.onUpdate(guest) });
    if (current.needsApproval) list.push({ label: t("settings.extensions.review"), icon: "shield-check", onSelect: () => props.onReview(guest) });
    if (!current.enterpriseBlocked) {
      list.push({
        label: current.enabled ? t("settings.extensions.actions.disable") : t("settings.extensions.actions.enable"),
        icon: current.enabled ? "pause" : "play",
        onSelect: () => void props.onSetEnabled(guest.id, guest.name, !current.enabled),
      });
    }
    if (current.sourceUrl) list.push({ label: t("settings.extensions.actions.openSource"), icon: "external-link", onSelect: () => props.context.open(current.sourceUrl ?? "") });
    if (current.canRemove) list.push({ label: t("settings.extensions.remove"), icon: "delete-bin", destructive: true, onSelect: () => void props.onRemove(guest.id, guest.name) });
    return list;
  };
  return (
    <SettingsCard
      testID={props.testID}
      icon={<GuestIcon icon={resolveGuestIconName(props.guest.icon)} iconSrc={iconSrcOf(props.guest, props.context)} class="size-5 text-foreground" />}
      title={props.guest.name}
      badges={(
        <>
          <If when={state().update}><SettingsCardPill tone="info">{t("settings.extensions.update.badge", { version: state().update?.version ?? "" })}</SettingsCardPill></If>
          <SettingsCardPill tone={state().statusTone}>{translate(state().statusKey)}</SettingsCardPill>
        </>
      )}
      footer={(
        <>
          <Text class="truncate">{extensionMeta(props.guest)}</Text>
          <If when={state().builtIn}><SettingsCardChip>{t("settings.extensions.source.bundled")}</SettingsCardChip></If>
        </>
      )}
      muted={!state().enabled}
      onOpen={props.onOpen}
      actionsLabel={t("settings.extensions.grid.actionsAria", { name: props.guest.name })}
      actions={actions()}
    />
  );
}

function Notice(props: { tone: "warning" | "info"; testID?: string; children: JSX.Element }) {
  return (
    <View testID={props.testID} class={`flex-row flex-wrap items-center justify-between gap-2 rounded-lg p-3 ${props.tone === "warning" ? "bg-status-warning/10" : "bg-status-info/10"}`}>
      {props.children}
    </View>
  );
}

export function ExtensionDetail(props: ExtensionHandlers & { guest: InstalledGuest; context: ExtensionPageContext; onBack: () => void; testID?: string }) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const state = () => extensionState(props.guest, props.context);
  const permissions = () => servicePermissionList(props.guest);
  const serviceFailure = signal<{ at: number; output: string } | null>(null);
  const watched = computed(() => props.guest.service && props.guest.enabled !== false ? props.guest.id : null);
  const revision = computed(() => props.guest.revision);
  effect(() => {
    void revision();
    const watchedId = watched();
    const load = untracked(() => props.context.guestService?.loadGuestServiceFailure);
    if (watchedId === null || !load) return;
    let current = true;
    untracked(() => void load(watchedId).then((failure) => {
      if (current) serviceFailure.set(failure);
    }));
    return () => { current = false; };
  });
  const location = () => props.guest.path || props.guest.id;
  const hasPermissions = () => Boolean(permissions()) || Boolean(props.guest.service);
  const opencodePlugins = computed(() => useGuestsStore((store) => store.opencodePlugins));
  const pluginAdded = signal<string | null>(null);
  const guestId = computed(() => props.guest.id);
  effect(() => {
    void guestId();
    untracked(() => pluginAdded.set(null));
  });
  const pluginNotice = computed(() => props.context.openCodePluginNotice?.({
    guest: props.guest,
    plugins: opencodePlugins(),
    active: state().enabled && !state().needsApproval && !state().enterpriseBlocked,
    added: pluginAdded(),
  }) ?? null);
  const hasNotices = () => state().enterpriseBlocked || state().needsApproval || Boolean(state().update) || pluginNotice() !== null;
  const meta = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

  return (
    <SettingsPageLayout
      testID={props.testID}
      title={props.guest.name}
      titleLeading={(
        <>
          <SettingsBackButton testID={id("back")} label={t("settings.extensions.detail.back")} onClick={props.onBack} />
          <GuestIcon icon={resolveGuestIconName(props.guest.icon)} iconSrc={iconSrcOf(props.guest, props.context)} class="size-5 shrink-0 text-foreground" />
        </>
      )}
      titleAccessory={<SettingsCardPill tone={state().statusTone}>{translate(state().statusKey)}</SettingsCardPill>}
      headerEnd={(
        <View class="flex-row items-center gap-2">
          {state().enterpriseBlocked ? null : (
            <Button
              testID={id("toggle")}
              size="sm"
              variant={state().enabled ? "outline" : "default"}
              disabled={props.busy}
              accessibilityLabel={state().enabled
                ? t("settings.extensions.actions.disable.aria", { name: props.guest.name })
                : t("settings.extensions.actions.enable.aria", { name: props.guest.name })}
              label={state().enabled ? t("settings.extensions.actions.disable") : t("settings.extensions.actions.enable")}
              onPress={() => void props.onSetEnabled(props.guest.id, props.guest.name, !state().enabled)}
            />
          )}
          <If when={state().canRemove}>
            <Button
              testID={id("remove")}
              size="sm"
              variant="ghost"
              class="text-status-error hover:text-status-error"
              disabled={props.busy}
              accessibilityLabel={t("settings.extensions.remove.aria", { name: props.guest.name })}
              onPress={() => void props.onRemove(props.guest.id, props.guest.name).then(props.onBack)}
            >
              <Icon name="delete-bin" class="size-3.5" />
              <Text>{t("settings.extensions.remove")}</Text>
            </Button>
          </If>
        </View>
      )}
    >
      <If when={hasNotices()}>
        <SettingsSection testID={id("notices")} contentClass="gap-2">
          <If when={state().enterpriseBlocked}>
            <View testID={id("enterprise")} class="rounded-lg bg-status-warning/10 p-3">
              <Text class={`${meta} text-status-warning`}>{t("settings.extensions.enterpriseBlocked")}</Text>
            </View>
          </If>
          <If when={state().needsApproval}>
            <Notice tone="warning" testID={id("approval")}>
              <Text class={`${meta} text-status-warning`}>{t("settings.extensions.status.needsApproval")}</Text>
              <Button testID={id("review")} size="sm" disabled={props.busy} accessibilityLabel={t("settings.extensions.review.aria", { name: props.guest.name })} label={t("settings.extensions.review")} onPress={() => props.onReview(props.guest)} />
            </Notice>
          </If>
          <If when={state().update}>
            <Notice tone="info" testID={id("update")}>
              <Text class={`${meta} text-status-info`}>{t("settings.extensions.update.badge", { version: state().update?.version ?? "" })}</Text>
              <Button
                testID={id("update-action")}
                size="sm"
                disabled={props.busy}
                accessibilityLabel={t("settings.extensions.update.action.aria", { name: props.guest.name, version: state().update?.version ?? "" })}
                label={t("settings.extensions.update.action")}
                onPress={() => void props.onUpdate(props.guest)}
              />
            </Notice>
          </If>
          <If when={pluginNotice()}>
            {(notice: () => OpenCodePluginNotice) => (
              <OpenCodePluginBanner
                testID={id("plugin")}
                guest={props.guest}
                notice={notice()}
                busy={props.busy}
                onAdded={(path: string) => pluginAdded.set(path)}
                addGuestPluginToGlobalConfig={props.context.addGuestPluginToGlobalConfig}
                loadGuestCatalog={props.context.loadGuestCatalog}
              />
            )}
          </If>
        </SettingsSection>
      </If>

      <SettingsSection testID={id("details")} title={t("settings.extensions.detail.section.details")} contentClass="gap-3">
        <View>
          <SettingsFieldRow label={t("settings.extensions.detail.field.source")}>
            <Text class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">{translate(sourceKey(props.guest.source))}</Text>
            <If when={state().sourceUrl}>
              <Button testID={id("source")} size="sm" variant="ghost" onPress={() => props.context.open(state().sourceUrl ?? "")}>
                <Icon name="external-link" class="size-3.5" />
                <Text>{t("settings.extensions.actions.openSource")}</Text>
              </Button>
            </If>
          </SettingsFieldRow>
          <If when={props.guest.version}>
            <SettingsFieldRow label={t("settings.extensions.detail.field.version")}>
              <Text class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] tabular-nums text-foreground">{`v${props.guest.version}`}</Text>
            </SettingsFieldRow>
          </If>
          <SettingsFieldRow label={t("settings.extensions.detail.field.location")} alignEnd={false} controlClass="min-w-0 flex-1">
            <Text testID={id("location")} class={`${meta} min-w-0 truncate font-mono text-muted-foreground`} style={{ direction: "ltr" }}>{location()}</Text>
          </SettingsFieldRow>
        </View>
        <If when={state().builtIn}><Text class={SETTINGS_HELPER_CLASS}>{t("settings.extensions.builtIn.info")}</Text></If>
        <If when={serviceFailure()}>
          <View testID={id("service-failure")} class="flex-col gap-1">
            <Text class={`${meta} text-status-error`}>{t("settings.extensions.service.failed")}</Text>
            <If when={serviceFailure()?.output}>
              <View class="max-h-40 rounded-lg bg-surface-muted p-2" style={{ direction: "ltr" }}>
                <Text class="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{serviceFailure()?.output ?? ""}</Text>
              </View>
            </If>
          </View>
        </If>
        <If when={props.guest.needsConfiguration}>
          <Text class={`${meta} text-status-warning`}>{t("settings.extensions.service.needsConfiguration", { message: props.guest.needsConfiguration })}</Text>
        </If>
      </SettingsSection>

      <ExtensionFoldersSection
        testID={id("folders")}
        guest={props.guest}
        busy={props.busy}
        setGuestFolders={props.context.guestInstall?.setGuestFolders}
        reloadGuestCatalog={props.context.reloadGuestCatalog}
        formatPath={props.context.formatPath}
        canRequestNativeDirectoryAccess={props.context.desktopFiles?.canRequestNativeDirectoryAccess()}
        requestDirectoryAccess={async () => await props.context.desktopFiles?.requestDirectoryAccess("") ?? { success: false }}
      />
      <If when={hasPermissions()}>
        <SettingsSection testID={id("permissions")} title={t("settings.extensions.detail.section.permissions")} contentClass="gap-3">
          <If when={permissions()}><Text class={`${meta} text-foreground`}>{t("settings.extensions.service.permissions", { list: permissions() })}</Text></If>
          <If when={props.guest.sessionEvents}>
            <Text class={`${meta} text-foreground`}>
              {t("settings.extensions.service.sessionEvents", { list: (props.guest.sessionEvents?.events ?? []).map((type) => translate(SESSION_EVENT_LABEL_KEYS[type])).join(", ") })}
            </Text>
          </If>
          <If when={props.guest.service?.keepRunning || props.guest.service?.schedule}>
            <Text class={`${meta} text-foreground`}>
              {t("settings.extensions.service.runsAlone", {
                list: [
                  ...(props.guest.service?.keepRunning ? [t("settings.extensions.capability.service.keepRunning")] : []),
                  ...(props.guest.service?.schedule ?? []).map((entry) => entry.cron),
                ].join(", "),
              })}
            </Text>
          </If>
          <If when={props.guest.waits?.length}>
            <Text class={`${meta} text-foreground`}>{t("settings.extensions.service.waits", { list: (props.guest.waits ?? []).map((wait) => wait.title).join(", ") })}</Text>
          </If>
          <If when={props.guest.notifications}><Text class={`${meta} text-foreground`}>{t("settings.extensions.service.providesNotifications")}</Text></If>
          <If when={props.guest.tracker}><Text class={`${meta} text-foreground`}>{t("settings.extensions.service.providesTracker", { label: props.guest.tracker?.label ?? "" })}</Text></If>
          <ExtensionProviderPermissions guest={props.guest} />
          <If when={props.guest.service}><Text class={`${meta} text-status-warning`}>{t("settings.extensions.service.warning")}</Text></If>
          <Each of={state().enabled ? props.guest.service?.socketBindings ?? [] : []} key={(binding) => binding.id}>{(binding) => (
            <SocketOverrideRow
              testID={id(`socket-${untracked(binding).id}`)}
              guest={props.guest}
              binding={binding()}
              busy={props.busy}
              context={props.context}
              onSaved={props.context.loadGuestCatalog ?? (async () => {})}
            />
          )}</Each>
        </SettingsSection>
      </If>
    </SettingsPageLayout>
  );
}

export function UnreadableExtensionCard(props: { guest: UnreadableGuest; busy: boolean; onRemove: (id: string, name: string) => Promise<void>; testID?: string }) {
  const name = () => props.guest.name ?? props.guest.id ?? t("settings.extensions.unreadable.unnamed");
  const removableId = () => (props.guest.builtIn ? null : props.guest.id);
  return (
    <SettingsCard
      testID={props.testID}
      icon={<Icon name="error-warning" class="size-5 text-status-error" />}
      title={name()}
      badges={<SettingsCardPill tone="error">{t("settings.extensions.status.unreadable")}</SettingsCardPill>}
      footer={(
        <>
          <Text class="min-w-0 flex-1 truncate">{t("settings.extensions.unreadable.hint")}</Text>
          <If when={removableId()}>
            <Button
              testID={props.testID ? `${props.testID}-remove` : undefined}
              variant="ghost"
              size="xs"
              class="shrink-0 !font-normal"
              disabled={props.busy}
              accessibilityLabel={t("settings.extensions.remove.aria", { name: name() })}
              label={t("settings.extensions.remove")}
              onPress={() => {
                const removable = removableId();
                if (removable) void props.onRemove(removable, name());
              }}
            />
          </If>
        </>
      )}
    />
  );
}
