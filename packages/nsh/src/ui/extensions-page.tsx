import { Picker, Text, View, computed, effect, signal, untracked } from "nsh";
import type { JSX, PickFilesOptions } from "nsh";
import { FileDropZone } from "openchamber-native";
import { isGuestApproved } from "@openchamber/sdk";

import type { approveExtension as ApproveExtension } from "@/components/sections/extensions/approveExtension";
import type { useInstallFolders as UseInstallFolders } from "@/components/sections/extensions/useInstallFolders";
import { errorToastKey, updateErrorToastKey } from "@/components/sections/extensions/extensionToasts";
import type * as GitApi from "@/lib/gitApi";
import type * as GuestInstall from "@/lib/guests/install";
import type * as GuestService from "@/lib/guests/service";
import type * as GuestUpdates from "@/lib/guests/updates";
import type * as Desktop from "@/lib/desktop";
import type { addGuestPluginToGlobalConfig as AddGuestPluginToGlobalConfig, openCodePluginNotice as OpenCodePluginNoticeOf } from "@/lib/guests/opencode-plugin";
import type { guestPackageIconSrc } from "@/lib/guests/icon";
import { describeGuestRequestFailure } from "@/lib/guests/request-failure";
import { useGuestsStore } from "@/lib/guests/store";
import type { InstalledGuest } from "@/lib/guests/types";
import { getRuntimeKey } from "@/lib/runtime-switch";
import type { GitIdentityProfile } from "@/stores/useGitIdentitiesStore";

import { openUrl } from "../host/open-url";
import { locale, t, translate } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { cx } from "./class-names";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { ExtensionCard, ExtensionDetail, UnreadableExtensionCard } from "./extension-detail";
import type { ExtensionHandlers, ExtensionPageContext } from "./extension-detail";
import { ExtensionInstallFolders } from "./extension-folders-field";
import { IdentityDropdown } from "./git-header";
import { GuestApprovalDialog } from "./guest-approval-dialog";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { settingsAnchor } from "./settings-anchors";
import { SETTINGS_CARD_GRID_CLASS, SettingsAddCard } from "./settings-cards";
import { SettingsPageLayout } from "./settings-page-layout";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";

type InstallSource =
  | { kind: "input"; input: string; gitIdentityId?: string }
  | { kind: "file"; file: File };
type DroppedFiles = Parameters<NonNullable<Parameters<typeof FileDropZone>[0]["onFiles"]>>[0]["files"];
type AuthenticatedAsset = Parameters<typeof guestPackageIconSrc>[2];
type InstallFolders = ReturnType<typeof UseInstallFolders>;
type GuestInstallRequest = { source: string; confirmed: boolean };

export type ExtensionsPageProps = {
  loadGuestCatalog?: () => Promise<void>;
  reloadGuestCatalog?: () => Promise<void>;
  addGuestPluginToGlobalConfig?: typeof AddGuestPluginToGlobalConfig;
  formatPath?: (path: string) => string;
  pickFiles?: typeof Picker.pickFiles;
  guestInstall?: Pick<typeof GuestInstall, "installGuest" | "setGuestEnabled" | "uninstallGuest"> & Partial<Pick<typeof GuestInstall, "setGuestFolders" | "uploadGuestZip">>;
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

const needsApprovalOf = (guest: InstalledGuest) => !isGuestApproved(guest.capabilities);
const openOutside = async (url: string): Promise<boolean> => (await openUrl(url)).opened;
const noopFolders: InstallFolders = {
  field: { folders: [], draft: "", onChange: () => {}, onDraftChange: () => {} },
  reset: () => {},
  offerStored: () => {},
  dropStored: () => {},
  forRequest: () => [],
};

const ZIP_MAX_BYTES = 512 * 1024 * 1024;
const ZIP_FILTER = { name: "ZIP Archive", extensions: ["zip"] };
const isZipName = (name: string) => name.toLowerCase().endsWith(".zip");
const sourceLabel = (source: InstallSource) => source.kind === "file" ? source.file.name : source.input;

function CardGrid(props: { testID?: string; children: JSX.Element }) {
  return <View testID={props.testID} class={SETTINGS_CARD_GRID_CLASS}>{props.children}</View>;
}

export function ExtensionsPage(props: ExtensionsPageProps) {
  const browseAnchor = settingsAnchor(() => "extensions.browse");
  const checkAnchor = settingsAnchor(() => "extensions.updates.check");
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const context: ExtensionPageContext = {
    ...props,
    needsApproval: (guest: InstalledGuest) => (props.guestNeedsApproval ?? needsApprovalOf)(guest),
    open: (url: string) => void (props.openExternalUrl ?? openOutside)(url),
  };
  const guests = select(useGuestsStore, (state) => state.guests);
  const updatable = computed(() => guests().filter((guest) => guest.source === "git" && guest.update));
  const unreadable = select(useGuestsStore, (state) => state.unreadable);
  const status = select(useGuestsStore, (state) => state.status);
  const catalogFailure = select(useGuestsStore, (state) => state.failure);
  const runtimeKey = select(useGuestsStore, (state) => state.runtimeKey);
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
        reinstall.set({ source, name: existing?.name ?? result.id ?? sourceLabel(source) });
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
    const api = props.guestInstall;
    if (!api) return;
    const folders = untracked(addOpen) ? installFolders().forRequest() : undefined;
    if (folders === null) return;
    const requestRuntimeKey = getRuntimeKey();
    installValue.set(sourceLabel(source));
    busy.set(true);
    const result = source.kind === "file"
      ? await api.uploadGuestZip?.(source.file, { ...options, folders }) ?? { ok: false as const, code: "failed" as const }
      : await api.installGuest(source.input, { ...options, gitIdentityId: source.gitIdentityId, folders });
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

  const installZip = async (file: File | undefined) => {
    if (!file || !isZipName(file.name)) {
      toast.error(t("settings.extensions.toast.invalidPath"));
      return;
    }
    await runInstall({ kind: "file", file });
  };

  const browseZip = async () => {
    const files = props.desktopFiles;
    if (!files || !nativePaths()) {
      const options: PickFilesOptions = { multiple: false, filters: [ZIP_FILTER], maxSize: ZIP_MAX_BYTES };
      const [picked] = await (props.pickFiles ? props.pickFiles(options) : Picker.pickFiles(options)).catch(() => []);
      if (picked) await installZip(picked.file ? new File([picked.file], picked.name, { type: picked.type }) : undefined);
      return;
    }
    const res = await files.requestFileAccess({ filters: [ZIP_FILTER] });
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

  const dropPath = async (uris: string[]) => {
    dropActive.set(false);
    if (untracked(busy) || untracked(unsupported)) return;
    const path = uris[0] ? pathOfUri(uris[0]) : null;
    if (!path) {
      toast.error(t("settings.extensions.toast.invalidPath"));
      return;
    }
    await runInstall({ kind: "input", input: path });
  };

  const dropFiles = async (files: DroppedFiles) => {
    dropActive.set(false);
    if (untracked(busy) || untracked(unsupported)) return;
    const [first] = files.items;
    if (!first && files.folders.length > 0) {
      toast.error(t("settings.extensions.toast.folderNeedsZip"));
      return;
    }
    await installZip(first ? new File([first.bytes], first.filename, { type: first.mime }) : undefined);
  };

  const dropHover = {
    onFileDragEnter: () => {
      if (!untracked(busy) && !untracked(unsupported)) dropActive.set(true);
    },
    onFileDragLeave: () => dropActive.set(false),
  };
  const dropArea = (enabled: boolean, body: () => JSX.Element, frame: () => { testID?: string; class: string }, contentClass?: string) => {
    if (!enabled) return <View testID={frame().testID} class={cx(frame().class, contentClass)}>{body()}</View>;
    if (nativePaths()) {
      return (
        <View testID={frame().testID} class={cx(frame().class, contentClass)} {...dropHover} onFileDrop={(event: { uris: string[] }) => void dropPath(event.uris)}>
          {body()}
        </View>
      );
    }
    return (
      <View testID={frame().testID} class={frame().class}>
        <FileDropZone maxBytes={ZIP_MAX_BYTES} {...dropHover} onFiles={({ files }) => void dropFiles(files)}>
          <View class={cx("relative", contentClass)}>{body()}</View>
        </FileDropZone>
      </View>
    );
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

  const handlers: Omit<ExtensionHandlers, "busy"> = {
    onReview: (guest) => approval.set(guest),
    onRemove: remove,
    onSetEnabled: setEnabled,
    onUpdate: update,
  };
  const selectedGuest = computed(() => {
    const selected = selectedId();
    return selected ? guests().find((guest) => guest.id === selected) ?? null : null;
  });
  const phone = () => props.isMobileSurface === true;
  const meta = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

  const addDrop = () => dropArea(!phone(), () => (
    <>
      <If when={dropActive()}>
        <View class="pointer-events-none absolute inset-0 z-10 items-center justify-center rounded-lg bg-background/80">
          <Text class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-primary">{t("settings.extensions.add.drop.active")}</Text>
        </View>
      </If>
      <View class="min-w-0 flex-row items-center gap-2">
        <View class="relative min-w-0 flex-1 flex-row items-center">
          <Input
            testID={id("add-input")}
            value={installValue()}
            onChange={(value) => installValue.set(value)}
            onSubmit={() => void add()}
            placeholder={t("settings.extensions.add.placeholder")}
            label={t("settings.extensions.add.label")}
            class="h-8 min-w-0 flex-1 rounded-md ps-3"
            inputClass={nativePaths() ? "pe-[3rem]" : "pe-[1.5rem]"}
            disabled={busy()}
          />
          <View class="absolute end-1 flex-row items-center gap-0.5">
            <If when={nativePaths()}>
              <Tooltip content={t("settings.extensions.add.browseFolder")}>
                <Button testID={id("browse-folder")} variant="ghost" size="icon" class="h-6 w-6 text-muted-foreground hover:text-foreground" accessibilityLabel={t("settings.extensions.add.browseFolder.aria")} disabled={busy()} onPress={() => void browseFolder()}>
                  <Icon name="folder" class="h-4 w-4" />
                </Button>
              </Tooltip>
            </If>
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
      {phone() ? null : <Text class="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{nativePaths() ? t("settings.extensions.add.drop") : t("settings.extensions.add.drop.zipOnly")}</Text>}
      <If when={identityLoadFailed()}><Text testID={id("identity-failed")} class={`${meta} text-destructive`}>{t("settings.extensions.identity.loadFailed")}</Text></If>
    </>
  ), () => ({
    testID: id("add-drop"),
    class: cx("relative", !phone() && "rounded-lg border border-dashed border-foreground/14 p-3 transition-colors", dropActive() && "border-primary bg-primary/5"),
  }), "gap-2");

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
          {addDrop()}
          <ExtensionInstallFolders
            testID={id("add-folders")}
            folders={installFolders().field.folders}
            draft={installFolders().field.draft}
            onChange={(folders) => installFolders().field.onChange(folders)}
            onDraftChange={(draft) => installFolders().field.onDraftChange(draft)}
            disabled={busy()}
            formatPath={props.formatPath}
            canRequestNativeDirectoryAccess={nativePaths()}
            requestDirectoryAccess={async () => await props.desktopFiles?.requestDirectoryAccess("") ?? { success: false }}
          />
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

  const listBody = () => dropArea(true, () => (
    <>
      <If when={dropActive() && !addOpen()}>
        <View class="pointer-events-none absolute inset-0 z-10 items-center justify-center rounded-xl border border-dashed border-primary bg-background/80">
          <Text class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-primary">{t("settings.extensions.add.drop.active")}</Text>
        </View>
      </If>
      <If when={status() !== "loading" && (status() === "error" || catalogFailure())}>
        <Text testID={id("load-failed")} class={`mb-4 ${meta} text-destructive`}>
          {`${t("settings.extensions.toast.loadFailed")}${catalogFailure() ? `\n${describeGuestRequestFailure(catalogFailure()!, translate)}` : ""}`}
        </Text>
      </If>
      <If when={unsupported()}>
        <Text testID={id("unsupported")} class={`${meta} text-muted-foreground`}>{t("settings.extensions.unsupported")}</Text>
      </If>
      <If when={!unsupported()}>
        <CardGrid testID={id("grid")}>
          <SettingsAddCard
            testID={id("add")}
            label={t("settings.extensions.grid.addTitle")}
            hint={t("settings.extensions.grid.addHint")}
            onClick={() => { installFolders().reset(); addOpen.set(true); }}
            settingsItem="extensions.add"
          />
          <Each of={guests()} key={(guest) => guest.id}>{(guest) => (
            <ExtensionCard testID={id(`card-${untracked(guest).id}`)} guest={guest()} context={context} onOpen={() => selectedId.set(guest().id)} busy={busy()} {...handlers} />
          )}</Each>
          <Each of={unreadable()}>{(guest, index) => (
            <UnreadableExtensionCard testID={id(`unreadable-${index()}`)} guest={guest()} busy={busy()} onRemove={remove} />
          )}</Each>
        </CardGrid>
      </If>
      <If when={status() === "ready" && !hasItems() && !unsupported()}>
        <Text testID={id("empty")} class={`pt-4 ${meta} text-muted-foreground`}>{t("settings.extensions.empty")}</Text>
      </If>
    </>
  ), () => ({ testID: id("body"), class: "relative" }));

  const list = () => (
    <SettingsPageLayout
      testID={props.testID}
      title={t("settings.page.extensions.title")}
      namedBySidebar
      headerEnd={unsupported() ? null : (
        <View class="flex-row items-center gap-2">
          {props.enterpriseMode ? null : (
            <Tooltip content={t("settings.extensions.browse.hint")} triggerClass="shrink-0">
              <Button ref={browseAnchor.ref} testID={id("browse")} variant="outline" size="sm" class={cx("h-9 shrink-0 gap-1.5", browseAnchor.highlightClass())} onPress={() => context.open(communityExtensionsUrl(locale()))}>
                <Icon name="compass-3" class="size-4" />
                <Text>{t("settings.extensions.browse.label")}</Text>
                <Icon name="external-link" class="size-3.5 text-muted-foreground" />
              </Button>
            </Tooltip>
          )}
          <If when={updatable().length > 1}>
            <Button testID={id("update-all")} variant="outline" size="sm" class="h-9 shrink-0" disabled={busy() || checking()} label={t("settings.extensions.updates.all")} onPress={() => void updateAll()} />
          </If>
          <Tooltip content={t("settings.extensions.updates.check")} triggerClass="shrink-0">
            <Button
              ref={checkAnchor.ref}
              testID={id("check-updates")}
              variant="ghost"
              size="icon"
              class={cx("h-9 w-9 shrink-0 text-muted-foreground", checkAnchor.highlightClass())}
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
      {listBody()}
    </SettingsPageLayout>
  );

  return (
    <>
      <If when={!selectedGuest()}>{list()}</If>
      <If when={selectedGuest()}>
        {(guest: () => InstalledGuest) => (
          <ExtensionDetail testID={id("detail")} guest={guest()} context={context} onBack={() => selectedId.set(null)} busy={busy()} {...handlers} />
        )}
      </If>
      {dialogs()}
    </>
  );
}
