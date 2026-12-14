import { Text, View, computed, effect, openUrl, signal, untracked } from "nsh";
import type { JSX } from "nsh";
import { isGuestApproved, type PublicSocketBinding } from "@openchamber/sdk";

import type { approveExtension as ApproveExtension } from "@/components/sections/extensions/approveExtension";
import type { useInstallFolders as UseInstallFolders } from "@/components/sections/extensions/useInstallFolders";
import { errorToastKey, updateErrorToastKey } from "@/components/sections/extensions/extensionToasts";
import type * as GitApi from "@/lib/gitApi";
import type * as GuestInstall from "@/lib/guests/install";
import type * as GuestService from "@/lib/guests/service";
import type * as GuestUpdates from "@/lib/guests/updates";
import type * as Desktop from "@/lib/desktop";
import type { openCodePluginNotice as OpenCodePluginNoticeOf } from "@/lib/guests/opencode-plugin";
import { guestPackageIconSrc, resolveGuestIconName } from "@/lib/guests/icon";
import { describeGuestRequestFailure } from "@/lib/guests/request-failure";
import { SESSION_EVENT_LABEL_KEYS } from "@/lib/guests/session-event-labels";
import { getGuestSourceUrl } from "@/lib/guests/source-url";
import { useGuestsStore } from "@/lib/guests/store";
import type { GuestSource, InstalledGuest, UnreadableGuest } from "@/lib/guests/types";
import type { I18nKey } from "@/lib/i18n";
import { getRuntimeKey } from "@/lib/runtime-switch";
import type { GitIdentityProfile } from "@/stores/useGitIdentitiesStore";

import { locale, t, translate } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { ExtensionFoldersSection, ExtensionInstallFolders } from "./extension-folders-field";
import { ExtensionProviderPermissions } from "./extension-provider-permissions";
import { IdentityDropdown } from "./git-header";
import { GuestApprovalDialog } from "./guest-approval-dialog";
import { GuestIcon } from "./guest-rail-icon";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { OpenCodePluginBanner } from "./open-code-plugin-banner";
import { SETTINGS_CARD_GRID_CLASS, SettingsAddCard, SettingsBackButton, SettingsCard, SettingsCardChip, SettingsCardPill, type SettingsCardAction, type SettingsCardTone } from "./settings-cards";
import { SettingsPageLayout } from "./settings-page-layout";
import { SETTINGS_HELPER_CLASS, SETTINGS_ICON_BUTTON_CLASS, SettingsFieldRow, SettingsSection } from "./settings-section";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";

type InstallSource = { kind: "input"; input: string; gitIdentityId?: string };
type AuthenticatedAsset = Parameters<typeof guestPackageIconSrc>[2];
type InstallFolders = ReturnType<typeof UseInstallFolders>;
type GuestInstallRequest = { source: string; confirmed: boolean };

export type ExtensionsPageProps = {
  loadGuestCatalog?: () => Promise<void>;
  guestInstall?: Pick<typeof GuestInstall, "installGuest" | "setGuestEnabled" | "uninstallGuest">;
  guestUpdates?: Pick<typeof GuestUpdates, "checkGuestUpdates" | "updateGuest">;
  guestService?: Pick<typeof GuestService, "loadGuestServiceFailure" | "setGuestServiceSocketPath">;
  guestNeedsApproval?: (guest: InstalledGuest) => boolean;
  closeGuestTabsById?: (guestId: string) => void;
  openCodePluginNotice?: typeof OpenCodePluginNoticeOf;
  approveExtension?: typeof ApproveExtension;
  installRequest?: { pending: boolean; take: () => GuestInstallRequest | null };
  gitIdentities?: Pick<typeof GitApi, "getGitIdentities" | "getGlobalGitIdentity">;
  enterpriseMode?: boolean;
  authenticatedAsset?: AuthenticatedAsset;
  isMobileSurface?: boolean;
  openExternalUrl?: (url: string) => Promise<boolean>;
  desktopFiles?: Pick<typeof Desktop, "canRequestNativeDirectoryAccess" | "requestDirectoryAccess" | "requestFileAccess">;
  installFolders?: InstallFolders;
  testID?: string;
};

const WEBSITE_LOCALE_PATHS = {
  uk: "uk", "zh-CN": "zh", "zh-TW": "zh", es: "es", "pt-BR": "pt", ko: "ko",
  pl: "pl", fr: "fr", ja: "ja", de: "de", tr: "tr", nl: "nl",
  en: null, ar: null, he: null, it: null, gl: null,
} as const;

const communityExtensionsUrl = (current: keyof typeof WEBSITE_LOCALE_PATHS): string => {
  const path = WEBSITE_LOCALE_PATHS[current];
  return path ? `https://openchamber.dev/${path}/extensions/` : "https://openchamber.dev/extensions/";
};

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

const needsApprovalOf = (guest: InstalledGuest) => !isGuestApproved(guest.capabilities);
const openOutside = async (url: string): Promise<boolean> => (await openUrl(url)).opened;
const noopFolders: InstallFolders = {
  field: { folders: [], draft: "", onChange: () => {}, onDraftChange: () => {} },
  reset: () => {},
  offerStored: () => {},
  dropStored: () => {},
  forRequest: () => [],
};

type ExtensionHandlers = {
  busy: boolean;
  onReview: (guest: InstalledGuest) => void;
  onRemove: (id: string, name: string) => Promise<void>;
  onSetEnabled: (id: string, name: string, enabled: boolean) => Promise<void>;
  onUpdate: (guest: InstalledGuest) => Promise<void>;
};

type PageContext = ExtensionsPageProps & { needsApproval: (guest: InstalledGuest) => boolean; open: (url: string) => void };

const extensionState = (guest: InstalledGuest, context: PageContext) => {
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

const iconSrcOf = (guest: InstalledGuest, context: PageContext) => (
  context.authenticatedAsset ? guestPackageIconSrc(guest.id, guest.icon, context.authenticatedAsset) ?? undefined : undefined
);

function SocketOverrideRow(props: { guest: InstalledGuest; binding: PublicSocketBinding; busy: boolean; context: PageContext; onSaved: () => Promise<void>; testID?: string }) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const value = signal(props.binding.override ?? props.binding.resolved ?? "");
  const saving = signal(false);
  const editing = signal(!props.binding.resolved);
  effect(() => {
    const next = props.binding.override ?? props.binding.resolved ?? "";
    const resolved = props.binding.resolved;
    untracked(() => {
      value.set(next);
      if (!resolved) editing.set(true);
    });
  });
  const save = async (next: string | null) => {
    saving.set(true);
    const ok = await (props.context.guestService?.setGuestServiceSocketPath(props.guest.id, props.binding.id, next) ?? Promise.resolve(false));
    saving.set(false);
    if (!ok) {
      toast.error(t("settings.extensions.toast.socketSaveFailed"));
      return;
    }
    toast.success(t("settings.extensions.toast.socketSaved", { name: props.guest.name }));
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
      {editing() ? (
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
          {props.binding.override ? (
            <Button testID={id("clear")} variant="ghost" size="xs" disabled={off()} accessibilityLabel={t("settings.extensions.service.socket.clear.aria", { id: props.binding.id })} label={t("settings.extensions.service.socket.clear")} onPress={() => void save(null)} />
          ) : null}
          {props.binding.resolved ? (
            <Button testID={id("cancel")} variant="ghost" size="xs" disabled={off()} accessibilityLabel={t("settings.extensions.service.socket.cancel.aria", { id: props.binding.id })} label={t("settings.extensions.service.socket.cancel")} onPress={cancel} />
          ) : null}
        </View>
      ) : (
        <View class="min-w-0 flex-row items-center gap-1">
          <Text testID={id("resolved")} class="min-w-0 flex-1 truncate text-[12.5px] leading-[18px] text-muted-foreground">
            {props.binding.resolved
              ? t("settings.extensions.service.socket.resolved", { path: props.binding.resolved })
              : t("settings.extensions.service.socket.unresolved")}
          </Text>
          <Button testID={id("edit")} variant="ghost" size="icon" class={SETTINGS_ICON_BUTTON_CLASS} disabled={off()} accessibilityLabel={t("settings.extensions.service.socket.edit.aria", { id: props.binding.id })} onPress={() => editing.set(true)}>
            <Icon name="pencil" class="h-3.5 w-3.5" />
          </Button>
        </View>
      )}
    </View>
  );
}

function ExtensionCard(props: ExtensionHandlers & { guest: InstalledGuest; context: PageContext; onOpen: () => void; testID?: string }) {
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
          {state().update ? <SettingsCardPill tone="info">{t("settings.extensions.update.badge", { version: state().update?.version ?? "" })}</SettingsCardPill> : null}
          <SettingsCardPill tone={state().statusTone}>{translate(state().statusKey)}</SettingsCardPill>
        </>
      )}
      footer={(
        <>
          <Text class="truncate">{extensionMeta(props.guest)}</Text>
          {state().builtIn ? <SettingsCardChip>{t("settings.extensions.source.bundled")}</SettingsCardChip> : null}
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

function ExtensionDetail(props: ExtensionHandlers & { guest: InstalledGuest; context: PageContext; onBack: () => void; testID?: string }) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const state = () => extensionState(props.guest, props.context);
  const permissions = () => servicePermissionList(props.guest);
  const serviceFailure = signal<{ at: number; output: string } | null>(null);
  effect(() => {
    const guest = props.guest;
    void guest.revision;
    const load = props.context.guestService?.loadGuestServiceFailure;
    if (!guest.service || guest.enabled === false || !load) return;
    let current = true;
    untracked(() => void load(guest.id).then((failure) => {
      if (current) serviceFailure.set(failure);
    }));
    return () => { current = false; };
  });
  const location = () => props.guest.path || props.guest.id;
  const hasPermissions = () => Boolean(permissions()) || Boolean(props.guest.service);
  const opencodePlugins = computed(() => useGuestsStore((store) => store.opencodePlugins));
  const pluginAdded = signal<string | null>(null);
  effect(() => {
    void props.guest.id;
    untracked(() => pluginAdded.set(null));
  });
  const pluginNotice = () => props.context.openCodePluginNotice?.({
    guest: props.guest,
    plugins: opencodePlugins(),
    active: state().enabled && !state().needsApproval && !state().enterpriseBlocked,
    added: pluginAdded(),
  }) ?? null;
  const hasNotices = () => state().enterpriseBlocked || state().needsApproval || Boolean(state().update) || pluginNotice() !== null;
  const meta = "text-[12.5px] leading-[18px]";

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
          {state().canRemove ? (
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
          ) : null}
        </View>
      )}
    >
      {hasNotices() ? (
        <SettingsSection testID={id("notices")} contentClass="gap-2">
          {state().enterpriseBlocked ? (
            <View testID={id("enterprise")} class="rounded-lg bg-status-warning/10 p-3">
              <Text class={`${meta} text-status-warning`}>{t("settings.extensions.enterpriseBlocked")}</Text>
            </View>
          ) : null}
          {state().needsApproval ? (
            <Notice tone="warning" testID={id("approval")}>
              <Text class={`${meta} text-status-warning`}>{t("settings.extensions.status.needsApproval")}</Text>
              <Button testID={id("review")} size="sm" disabled={props.busy} accessibilityLabel={t("settings.extensions.review.aria", { name: props.guest.name })} label={t("settings.extensions.review")} onPress={() => props.onReview(props.guest)} />
            </Notice>
          ) : null}
          {state().update ? (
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
          ) : null}
          {() => {
            const notice = pluginNotice();
            return notice ? <OpenCodePluginBanner guest={props.guest} notice={notice} busy={props.busy} onAdded={(path: string | null) => pluginAdded.set(path)} /> : null;
          }}
        </SettingsSection>
      ) : null}

      <SettingsSection testID={id("details")} title={t("settings.extensions.detail.section.details")} contentClass="gap-3">
        <View>
          <SettingsFieldRow label={t("settings.extensions.detail.field.source")}>
            <Text class="text-[13.5px] leading-[20px] text-foreground">{translate(sourceKey(props.guest.source))}</Text>
            {state().sourceUrl ? (
              <Button testID={id("source")} size="sm" variant="ghost" onPress={() => props.context.open(state().sourceUrl ?? "")}>
                <Icon name="external-link" class="size-3.5" />
                <Text>{t("settings.extensions.actions.openSource")}</Text>
              </Button>
            ) : null}
          </SettingsFieldRow>
          {props.guest.version ? (
            <SettingsFieldRow label={t("settings.extensions.detail.field.version")}>
              <Text class="text-[13.5px] leading-[20px] tabular-nums text-foreground">{`v${props.guest.version}`}</Text>
            </SettingsFieldRow>
          ) : null}
          <SettingsFieldRow label={t("settings.extensions.detail.field.location")} alignEnd={false} controlClass="min-w-0 flex-1">
            <Text testID={id("location")} class={`${meta} min-w-0 truncate font-mono text-muted-foreground`} style={{ direction: "ltr" }}>{location()}</Text>
          </SettingsFieldRow>
        </View>
        {state().builtIn ? <Text class={SETTINGS_HELPER_CLASS}>{t("settings.extensions.builtIn.info")}</Text> : null}
        {serviceFailure() ? (
          <View testID={id("service-failure")} class="flex-col gap-1">
            <Text class={`${meta} text-status-error`}>{t("settings.extensions.service.failed")}</Text>
            {serviceFailure()?.output ? (
              <View class="max-h-40 rounded-lg bg-surface-muted p-2" style={{ direction: "ltr" }}>
                <Text class="text-[12px] leading-[17px] text-muted-foreground">{serviceFailure()?.output ?? ""}</Text>
              </View>
            ) : null}
          </View>
        ) : null}
        {props.guest.needsConfiguration ? (
          <Text class={`${meta} text-status-warning`}>{t("settings.extensions.service.needsConfiguration", { message: props.guest.needsConfiguration })}</Text>
        ) : null}
      </SettingsSection>

      <ExtensionFoldersSection guest={props.guest} busy={props.busy} />
      {hasPermissions() ? (
        <SettingsSection testID={id("permissions")} title={t("settings.extensions.detail.section.permissions")} contentClass="gap-3">
          {permissions() ? <Text class={`${meta} text-foreground`}>{t("settings.extensions.service.permissions", { list: permissions() })}</Text> : null}
          {props.guest.sessionEvents ? (
            <Text class={`${meta} text-foreground`}>
              {t("settings.extensions.service.sessionEvents", { list: props.guest.sessionEvents.events.map((type) => translate(SESSION_EVENT_LABEL_KEYS[type])).join(", ") })}
            </Text>
          ) : null}
          {props.guest.service?.keepRunning || props.guest.service?.schedule ? (
            <Text class={`${meta} text-foreground`}>
              {t("settings.extensions.service.runsAlone", {
                list: [
                  ...(props.guest.service.keepRunning ? [t("settings.extensions.capability.service.keepRunning")] : []),
                  ...(props.guest.service.schedule ?? []).map((entry) => entry.cron),
                ].join(", "),
              })}
            </Text>
          ) : null}
          {props.guest.waits?.length ? (
            <Text class={`${meta} text-foreground`}>{t("settings.extensions.service.waits", { list: props.guest.waits.map((wait) => wait.title).join(", ") })}</Text>
          ) : null}
          {props.guest.notifications ? <Text class={`${meta} text-foreground`}>{t("settings.extensions.service.providesNotifications")}</Text> : null}
          {props.guest.tracker ? <Text class={`${meta} text-foreground`}>{t("settings.extensions.service.providesTracker", { label: props.guest.tracker.label })}</Text> : null}
          <ExtensionProviderPermissions guest={props.guest} />
          {props.guest.service ? <Text class={`${meta} text-status-warning`}>{t("settings.extensions.service.warning")}</Text> : null}
          {state().enabled
            ? (props.guest.service?.socketBindings ?? []).map((binding) => (
              <SocketOverrideRow
                testID={id(`socket-${binding.id}`)}
                guest={props.guest}
                binding={binding}
                busy={props.busy}
                context={props.context}
                onSaved={props.context.loadGuestCatalog ?? (async () => {})}
              />
            ))
            : null}
        </SettingsSection>
      ) : null}
    </SettingsPageLayout>
  );
}

function UnreadableExtensionCard(props: { guest: UnreadableGuest; busy: boolean; onRemove: (id: string, name: string) => Promise<void>; testID?: string }) {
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
          {removableId() ? (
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
          ) : null}
        </>
      )}
    />
  );
}

function CardGrid(props: { testID?: string; children: JSX.Element[] }) {
  return <View testID={props.testID} class={SETTINGS_CARD_GRID_CLASS}>{props.children}</View>;
}

export function ExtensionsPage(props: ExtensionsPageProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const context: PageContext = {
    ...props,
    needsApproval: (guest: InstalledGuest) => (props.guestNeedsApproval ?? needsApprovalOf)(guest),
    open: (url: string) => void (props.openExternalUrl ?? openOutside)(url),
  };
  const guests = computed(() => useGuestsStore((state) => state.guests));
  const updatable = computed(() => guests().filter((guest) => guest.source === "git" && guest.update));
  const unreadable = computed(() => useGuestsStore((state) => state.unreadable));
  const status = computed(() => useGuestsStore((state) => state.status));
  const catalogFailure = computed(() => useGuestsStore((state) => state.failure));
  const runtimeKey = computed(() => useGuestsStore((state) => state.runtimeKey));
  const identityData = signal<{ runtimeKey: string; profiles: GitIdentityProfile[]; global: Awaited<ReturnType<typeof GitApi.getGlobalGitIdentity>> } | null>(null);
  const identityLoadFailed = signal(false);
  const selectedGitIdentityId = signal("global");
  const unsupported = () => status() === "unsupported";
  const installValue = signal("");
  const busy = signal(false);
  const newlyAddedId = signal<string | null>(null);
  const checking = signal(false);
  let checkedOnOpen = false;
  const reinstall = signal<{ source: InstallSource; name: string } | null>(null);
  const approval = signal<InstalledGuest | null>(null);
  effect(() => {
    if (!approval()) untracked(() => newlyAddedId.set(null));
  });
  const dropActive = signal(false);
  const addOpen = signal(false);
  const installFolders = () => props.installFolders ?? noopFolders;
  const selectedId = signal<string | null>(null);
  const nativePaths = () => props.desktopFiles?.canRequestNativeDirectoryAccess() ?? false;
  const reload = () => (props.loadGuestCatalog ?? (async () => {}))();

  void reload();

  effect(() => {
    const key = runtimeKey();
    const off = unsupported();
    const identities = props.gitIdentities;
    let cancelled = false;
    untracked(() => {
      identityData.set(null);
      identityLoadFailed.set(false);
      selectedGitIdentityId.set("global");
      reinstall.set(null);
      approval.set(null);
      checkedOnOpen = false;
      if (off) return;
      if (!identities) {
        identityLoadFailed.set(true);
        return;
      }
      void Promise.all([identities.getGitIdentities(), identities.getGlobalGitIdentity()]).then(([profiles, global]) => {
        if (!cancelled) identityData.set({ runtimeKey: key, profiles, global });
      }).catch(() => {
        if (!cancelled) identityLoadFailed.set(true);
      });
    });
    return () => { cancelled = true; };
  });

  const identities = computed<GitIdentityProfile[]>(() => {
    const data = identityData()?.runtimeKey === runtimeKey() ? identityData() : null;
    return [{
      id: "global", name: t("settings.gitIdentities.editor.title.globalIdentity"),
      userName: data?.global?.userName ?? "", userEmail: data?.global?.userEmail ?? "",
      icon: "fingerprint", color: "info",
    }, ...(data?.profiles.filter((profile) => profile.id !== "global") ?? [])];
  });
  const selectedGitIdentity = () => identities().find((profile) => profile.id === selectedGitIdentityId()) ?? identities()[0];

  effect(() => {
    if (status() !== "ready" || checkedOnOpen) return;
    checkedOnOpen = true;
    const check = props.guestUpdates?.checkGuestUpdates;
    if (!check) return;
    const key = useGuestsStore.getState().runtimeKey;
    untracked(() => void check(false).then((result) => {
      if (result.ok) useGuestsStore.getState().applyUpdates(result.updates, key);
    }));
  });

  const checkForUpdates = async () => {
    const check = props.guestUpdates?.checkGuestUpdates;
    if (!check) return;
    checking.set(true);
    const key = useGuestsStore.getState().runtimeKey;
    const result = await check(true);
    checking.set(false);
    if (!result.ok) {
      toast.error(t("settings.extensions.toast.checkFailed"));
      return;
    }
    useGuestsStore.getState().applyUpdates(result.updates, key);
    if (Object.keys(result.updates).length === 0) toast.success(t("settings.extensions.toast.upToDate"));
  };

  const updateErrorToast = (result: Extract<Awaited<ReturnType<typeof GuestUpdates.updateGuest>>, { ok: false }>) => {
    toast.error(result.code === "host-too-old" && result.required
      ? t("settings.extensions.toast.hostTooOld", { version: result.required })
      : translate(updateErrorToastKey(result.code)));
  };

  const update = async (guest: InstalledGuest) => {
    const updateGuest = props.guestUpdates?.updateGuest;
    if (!updateGuest) return;
    busy.set(true);
    const result = await updateGuest(guest.id);
    busy.set(false);
    if (!result.ok) {
      updateErrorToast(result);
      return;
    }
    toast.success(t("settings.extensions.toast.updated", { name: result.guest.name, version: result.guest.version ?? "" }));
    await reload();
    if (context.needsApproval(result.guest)) approval.set(result.guest);
  };

  const updateAll = async () => {
    const updateGuest = props.guestUpdates?.updateGuest;
    if (!updateGuest) return;
    const targets = untracked(updatable);
    const startedOn = getRuntimeKey();
    busy.set(true);
    let updated = 0;
    let needsApproval: InstalledGuest | null = null;
    for (const guest of targets) {
      const result = await updateGuest(guest.id);
      if (getRuntimeKey() !== startedOn) return;
      if (!result.ok) {
        updateErrorToast(result);
        continue;
      }
      updated += 1;
      if (!needsApproval && context.needsApproval(result.guest)) needsApproval = result.guest;
    }
    busy.set(false);
    if (updated > 0) {
      toast.success(updated === targets.length
        ? t("settings.extensions.toast.updatedAll", { count: updated })
        : t("settings.extensions.toast.updatedSome", { count: updated, total: targets.length }));
    }
    await reload();
    if (needsApproval) approval.set(needsApproval);
  };

  const finishInstall = async (result: Awaited<ReturnType<typeof GuestInstall.installGuest>>, source: InstallSource, options: { allowConflictDialog?: boolean } = {}): Promise<boolean> => {
    if (!result.ok && result.code === "unreadable") {
      installValue.set("");
      reinstall.set(null);
      toast.error(translate(errorToastKey(result.code)));
      await reload();
      return false;
    }
    if (!result.ok) {
      if (options.allowConflictDialog !== false && (result.code === "id-taken" || result.code === "already-installed")) {
        const known = untracked(guests);
        const existing = result.id ? known.find((guest) => guest.id === result.id) ?? untracked(unreadable).find((guest) => guest.id === result.id) : undefined;
        installFolders().offerStored(known.find((guest) => guest.id === result.id)?.folders);
        reinstall.set({ source, name: existing?.name ?? result.id ?? source.input });
        return false;
      }
      const description = result.code === "host-too-old"
        ? (result.diagnostic ? describeGuestRequestFailure(result.diagnostic, translate) : undefined)
        : result.reason ?? (result.diagnostic ? describeGuestRequestFailure(result.diagnostic, translate) : undefined);
      toast.error(result.code === "host-too-old"
        ? (result.required ? t("settings.extensions.toast.hostTooOld", { version: result.required }) : t("settings.extensions.toast.failed"))
        : translate(errorToastKey(result.code)), { description });
      return false;
    }
    installValue.set("");
    reinstall.set(null);
    addOpen.set(false);
    toast.success(result.replaced
      ? t("settings.extensions.toast.reinstalled", { name: result.guest.name })
      : t("settings.extensions.toast.added", { name: result.guest.name }));
    await reload();
    if (context.needsApproval(result.guest)) {
      newlyAddedId.set(result.guest.id);
      approval.set(result.guest);
    }
    return true;
  };

  const runInstall = async (source: InstallSource, options: { replace?: boolean } = {}) => {
    const install = props.guestInstall?.installGuest;
    if (!install) return;
    const folders = untracked(addOpen) ? installFolders().forRequest() : undefined;
    if (folders === null) return;
    const requestRuntimeKey = getRuntimeKey();
    installValue.set(source.input);
    busy.set(true);
    const result = await install(source.input, { ...options, gitIdentityId: source.gitIdentityId, folders });
    busy.set(false);
    if (getRuntimeKey() !== requestRuntimeKey) return;
    await finishInstall(result, source, { allowConflictDialog: !options.replace });
  };

  effect(() => {
    const request = props.installRequest;
    if (!request?.pending || status() !== "ready" || busy()) return;
    untracked(() => {
      const taken = request.take();
      if (!taken) return;
      if (taken.confirmed) {
        void runInstall({ kind: "input", input: taken.source });
        return;
      }
      installValue.set(taken.source);
      installFolders().reset();
      addOpen.set(true);
    });
  });

  const add = async () => {
    const trimmed = untracked(installValue).trim();
    if (!trimmed) {
      toast.error(t("settings.extensions.toast.invalidPath"));
      return;
    }
    await runInstall({ kind: "input", input: trimmed, gitIdentityId: untracked(selectedGitIdentity).id });
  };

  const browseFolder = async () => {
    const files = props.desktopFiles;
    if (!files || !nativePaths()) return;
    const res = await files.requestDirectoryAccess("");
    if (res.success && res.path) await runInstall({ kind: "input", input: res.path });
  };

  const browseZip = async () => {
    const files = props.desktopFiles;
    if (!files || !nativePaths()) return;
    const res = await files.requestFileAccess({ filters: [{ name: "ZIP Archive", extensions: ["zip"] }] });
    if (res.success && res.path) await runInstall({ kind: "input", input: res.path });
  };

  const pathOfUri = (uri: string) => {
    try {
      const url = new URL(uri);
      return url.protocol === "file:" ? decodeURIComponent(url.pathname) : null;
    } catch {
      return null;
    }
  };

  const onDrop = async (uris: string[]) => {
    dropActive.set(false);
    if (untracked(busy)) return;
    const path = uris[0] ? pathOfUri(uris[0]) : null;
    if (!path || !nativePaths()) {
      toast.error(t(nativePaths() ? "settings.extensions.toast.invalidPath" : "settings.extensions.toast.folderNeedsZip"));
      return;
    }
    await runInstall({ kind: "input", input: path });
  };

  const dropHandlers = {
    onFileDragEnter: () => {
      if (!untracked(busy)) dropActive.set(true);
    },
    onFileDragLeave: () => dropActive.set(false),
    onFileDrop: (event: { uris: string[] }) => void onDrop(event.uris),
  };

  const remove = async (guestId: string, name: string) => {
    const uninstall = props.guestInstall?.uninstallGuest;
    if (!uninstall) return;
    busy.set(true);
    const result = await uninstall(guestId);
    busy.set(false);
    if (!result.ok) {
      toast.error(t("settings.extensions.toast.removeFailed"));
      return;
    }
    props.closeGuestTabsById?.(guestId);
    toast.success(t("settings.extensions.toast.removed", { name }));
    await reload();
  };

  const approve = async (guest: InstalledGuest) => {
    const run = props.approveExtension;
    if (!run) return;
    busy.set(true);
    await run(guest, { t: translate, setApproval: (next) => approval.set(next), settle: () => busy.set(false) });
  };

  const decline = async (guest: InstalledGuest) => {
    approval.set(null);
    await remove(guest.id, guest.name);
  };

  const setEnabled = async (guestId: string, name: string, enabled: boolean) => {
    const set = props.guestInstall?.setGuestEnabled;
    if (!set) return;
    busy.set(true);
    const ok = await set(guestId, enabled);
    busy.set(false);
    if (!ok) {
      toast.error(t("settings.extensions.toast.enabledFailed"));
      return;
    }
    if (!enabled) props.closeGuestTabsById?.(guestId);
    toast.success(enabled ? t("settings.extensions.toast.enabled", { name }) : t("settings.extensions.toast.disabled", { name }));
    await reload();
  };

  const handlers = (): ExtensionHandlers => ({
    busy: busy(),
    onReview: (guest) => approval.set(guest),
    onRemove: remove,
    onSetEnabled: setEnabled,
    onUpdate: update,
  });
  const selectedGuest = computed(() => {
    const selected = selectedId();
    return selected ? guests().find((guest) => guest.id === selected) ?? null : null;
  });
  const phone = () => props.isMobileSurface === true;
  const meta = "text-[12.5px] leading-[18px]";

  const dialogs = () => (
    <>
      <Dialog open={addOpen()} onOpenChange={(open) => { if (!untracked(busy)) addOpen.set(open); }}>
        <DialogContent testID={id("add-dialog")} class="max-w-xl">
          <DialogHeader>
            <DialogTitle>{t("settings.extensions.grid.addTitle")}</DialogTitle>
            <DialogDescription>
              {props.enterpriseMode ? `${t("settings.extensions.add.enterpriseRule")}\n\n${t("settings.extensions.add.info")}` : t("settings.extensions.add.info")}
            </DialogDescription>
          </DialogHeader>
          <View
            testID={id("add-drop")}
            class={cx("relative gap-2", !phone() && "rounded-lg border border-dashed border-foreground/14 p-3", dropActive() && "border-primary bg-primary/5")}
            {...(phone() ? {} : dropHandlers)}
          >
            {dropActive() ? (
              <View class="pointer-events-none absolute inset-0 z-10 items-center justify-center rounded-lg bg-background/80">
                <Text class="text-[13.5px] leading-[20px] text-primary">{t("settings.extensions.add.drop.active")}</Text>
              </View>
            ) : null}
            <View class="min-w-0 flex-row items-center gap-2">
              <View class="relative min-w-0 flex-1 flex-row items-center">
                <Input
                  testID={id("add-input")}
                  value={installValue()}
                  onChange={(value) => installValue.set(value)}
                  onSubmit={() => void add()}
                  placeholder={t("settings.extensions.add.placeholder")}
                  label={t("settings.extensions.add.label")}
                  class="h-8 min-w-0 flex-1 rounded-md"
                  inputClass={nativePaths() ? "pe-[48px]" : "pe-[24px]"}
                  disabled={busy()}
                />
                <View class="absolute end-1 flex-row items-center gap-0.5">
                  {nativePaths() ? (
                    <Tooltip content={t("settings.extensions.add.browseFolder")}>
                      <Button testID={id("browse-folder")} variant="ghost" size="icon" class="h-6 w-6 text-muted-foreground hover:text-foreground" accessibilityLabel={t("settings.extensions.add.browseFolder.aria")} disabled={busy()} onPress={() => void browseFolder()}>
                        <Icon name="folder" class="h-4 w-4" />
                      </Button>
                    </Tooltip>
                  ) : null}
                  <Tooltip content={t("settings.extensions.add.browseZip")}>
                    <Button testID={id("browse-zip")} variant="ghost" size="icon" class="h-6 w-6 text-muted-foreground hover:text-foreground" accessibilityLabel={t("settings.extensions.add.browseZip.aria")} disabled={busy()} onPress={() => void browseZip()}>
                      <Icon name="archive" class="h-4 w-4" />
                    </Button>
                  </Tooltip>
                </View>
              </View>
              <View class="shrink-0">
                <IdentityDropdown
                  activeProfile={selectedGitIdentity()}
                  identities={identities()}
                  onSelect={(profile: GitIdentityProfile) => selectedGitIdentityId.set(profile.id)}
                  isApplying={busy() || (!identityData() && !identityLoadFailed())}
                  iconOnly
                />
              </View>
            </View>
            {phone() ? null : <Text class="text-[12px] leading-[17px] text-muted-foreground">{nativePaths() ? t("settings.extensions.add.drop") : t("settings.extensions.add.drop.zipOnly")}</Text>}
            {identityLoadFailed() ? <Text testID={id("identity-failed")} class={`${meta} text-destructive`}>{t("settings.extensions.identity.loadFailed")}</Text> : null}
          </View>
          <ExtensionInstallFolders {...installFolders().field} disabled={busy()} />
          <DialogFooter>
            <Button testID={id("add-cancel")} size="sm" variant="ghost" disabled={busy()} label={t("settings.common.actions.cancel")} onPress={() => addOpen.set(false)} />
            <Button testID={id("add-submit")} size="sm" disabled={busy()} accessibilityLabel={t("settings.extensions.add.aria")} onPress={() => void add()}>
              {busy() ? <Icon name="loader-4" class="size-3.5 animate-spin" /> : <Icon name="add" class="h-4 w-4" />}
              <Text>{t("settings.extensions.add.action")}</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <GuestApprovalDialog
        guest={approval()}
        busy={busy()}
        onApprove={(guest: InstalledGuest) => void approve(guest)}
        onDecline={(guest: InstalledGuest) => void decline(guest)}
        onLater={approval() && approval()?.id !== newlyAddedId() ? () => approval.set(null) : undefined}
        onDismiss={() => approval.set(null)}
      />

      <Dialog
        open={reinstall() !== null}
        onOpenChange={(open) => {
          if (!open && !untracked(busy)) {
            reinstall.set(null);
            installFolders().dropStored();
          }
        }}
      >
        <DialogContent testID={id("reinstall-dialog")} class="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("settings.extensions.dialog.reinstallTitle")}</DialogTitle>
            <DialogDescription>{t("settings.extensions.dialog.reinstallDescription", { name: reinstall()?.name ?? "" })}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button testID={id("reinstall-cancel")} size="sm" variant="ghost" disabled={busy()} label={t("settings.common.actions.cancel")} onPress={() => { reinstall.set(null); installFolders().dropStored(); }} />
            <Button
              testID={id("reinstall-confirm")}
              size="sm"
              disabled={busy()}
              label={t("settings.extensions.dialog.reinstall")}
              onPress={() => {
                const pending = untracked(reinstall);
                if (pending) void runInstall(pending.source, { replace: true });
              }}
            />
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );

  const hasItems = () => guests().length > 0 || unreadable().length > 0;

  const list = () => (
    <SettingsPageLayout
      testID={props.testID}
      title={t("settings.page.extensions.title")}
      namedBySidebar
      headerEnd={unsupported() ? null : (
        <View class="flex-row items-center gap-2">
          {props.enterpriseMode ? null : (
            <Tooltip content={t("settings.extensions.browse.hint")} triggerClass="shrink-0">
              <Button testID={id("browse")} variant="outline" size="sm" class="h-9 shrink-0 gap-1.5" onPress={() => context.open(communityExtensionsUrl(locale()))}>
                <Icon name="compass-3" class="size-4" />
                <Text>{t("settings.extensions.browse.label")}</Text>
                <Icon name="external-link" class="size-3.5 text-muted-foreground" />
              </Button>
            </Tooltip>
          )}
          {updatable().length > 1 ? (
            <Button testID={id("update-all")} variant="outline" size="sm" class="h-9 shrink-0" disabled={busy() || checking()} label={t("settings.extensions.updates.all")} onPress={() => void updateAll()} />
          ) : null}
          <Tooltip content={t("settings.extensions.updates.check")} triggerClass="shrink-0">
            <Button
              testID={id("check-updates")}
              variant="ghost"
              size="icon"
              class="h-9 w-9 shrink-0 text-muted-foreground"
              disabled={busy() || checking() || status() !== "ready"}
              accessibilityLabel={t("settings.extensions.updates.check.aria")}
              onPress={() => void checkForUpdates()}
            >
              <Icon name="refresh" class={cx("size-4", checking() && "animate-spin")} />
            </Button>
          </Tooltip>
        </View>
      )}
    >
      <View testID={id("body")} class="relative" {...(unsupported() ? {} : dropHandlers)}>
        {dropActive() && !addOpen() ? (
          <View class="pointer-events-none absolute inset-0 z-10 items-center justify-center rounded-xl border border-dashed border-primary bg-background/80">
            <Text class="text-[13.5px] leading-[20px] text-primary">{t("settings.extensions.add.drop.active")}</Text>
          </View>
        ) : null}
        {status() !== "loading" && (status() === "error" || catalogFailure()) ? (
          <Text testID={id("load-failed")} class={`mb-4 ${meta} text-destructive`}>
            {`${t("settings.extensions.toast.loadFailed")}${catalogFailure() ? `\n${describeGuestRequestFailure(catalogFailure()!, translate)}` : ""}`}
          </Text>
        ) : null}
        {unsupported() ? (
          <Text testID={id("unsupported")} class={`${meta} text-muted-foreground`}>{t("settings.extensions.unsupported")}</Text>
        ) : (
          <CardGrid testID={id("grid")}>
            {[
              <SettingsAddCard
                testID={id("add")}
                label={t("settings.extensions.grid.addTitle")}
                hint={t("settings.extensions.grid.addHint")}
                onClick={() => { installFolders().reset(); addOpen.set(true); }}
                settingsItem="extensions.add"
              />,
              ...guests().map((guest) => (
                <ExtensionCard testID={id(`card-${guest.id}`)} guest={guest} context={context} onOpen={() => selectedId.set(guest.id)} {...handlers()} />
              )),
              ...unreadable().map((guest, index) => (
                <UnreadableExtensionCard testID={id(`unreadable-${index}`)} guest={guest} busy={busy()} onRemove={remove} />
              )),
            ]}
          </CardGrid>
        )}
        {status() === "ready" && !hasItems() && !unsupported() ? (
          <Text testID={id("empty")} class={`pt-4 ${meta} text-muted-foreground`}>{t("settings.extensions.empty")}</Text>
        ) : null}
      </View>
    </SettingsPageLayout>
  );

  return (
    <>
      <If when={selectedGuest()} else={list()}>
        {(guest: () => InstalledGuest) => (
          <ExtensionDetail testID={id("detail")} guest={guest()} context={context} onBack={() => selectedId.set(null)} {...handlers()} />
        )}
      </If>
      {dialogs()}
    </>
  );
}
