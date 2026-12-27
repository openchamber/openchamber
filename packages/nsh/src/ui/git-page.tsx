import { computed, effect, signal, Text, untracked, View } from "nsh";
import { isCompleteIdentity } from "@/lib/api/git-identity";
import type { GitIdentityProfile } from "@/lib/api/git-identity";
import { identityAccountConnected, identityDisplayName, unavailableAccountReason } from "@/lib/source-control/identity";
import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import type { SourceControlAuthAccount, SourceControlIdentity } from "@/lib/source-control/types";

import { Button } from "./button";
import { cx } from "./class-names";
import { ContextMenu, ContextMenuItem } from "./context-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { GitIdentityEditorDialog } from "./git-identity-editor-dialog";
import type { GitIdentityEditorDialogProps } from "./git-identity-editor-dialog";
import { GitSettings } from "./git-settings";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { ProviderIcon } from "./provider-icon";
import { SettingsPageLayout } from "./settings-page-layout";
import { SettingsSection } from "./settings-section";
import { toast } from "./toast";
import { t, translate } from "../lib/i18n";

const ICON_MAP = new Map<string, IconName>([
  ["branch", "git-branch"],
  ["briefcase", "briefcase"],
  ["house", "home"],
  ["graduation", "graduation-cap"],
  ["code", "code"],
  ["heart", "heart"],
]);

const COLOR_CLASS = new Map<string, string>([
  ["keyword", "text-syntax-keyword"],
  ["error", "text-status-error"],
  ["string", "text-syntax-string"],
  ["function", "text-syntax-function"],
  ["type", "text-syntax-type"],
]);

type Account = NonNullable<GitIdentityProfile["account"]>;

export type GitIdentitiesData = {
  profiles: readonly GitIdentityProfile[];
  globalIdentity: GitIdentityProfile | null;
  defaultGitIdentityId: string | null;
};

export type GitPageProps = {
  showGitignored?: boolean;
  setFilesViewShowGitignored?: (checked: boolean) => void;
  isMobile?: boolean;
  identities?: GitIdentitiesData;
  loadIdentities?: () => void;
  refreshIdentityAccounts?: (accounts: readonly (Account | null | undefined)[]) => void;
  deleteProfile?: (id: string) => Promise<boolean>;
  setDefaultGitIdentityId?: (id: string | null) => Promise<boolean>;
  connectedAccountIds?: (identity: SourceControlIdentity) => string[] | null;
  listedAccounts?: (account: Account) => Pick<SourceControlAuthAccount, "source" | "current" | "usable">[] | null;
  descriptorOf?: (provider: string) => SourceControlProviderDescriptor;
  providerDescriptor?: (id: string) => SourceControlProviderDescriptor | undefined;
  editor?: Pick<GitIdentityEditorDialogProps, "getProfileById" | "createProfile" | "updateProfile" | "accountOptions" | "refreshAccounts" | "providers" | "git">;
  testID?: string;
};

const EMPTY: GitIdentitiesData = { profiles: [], globalIdentity: null, defaultGitIdentityId: null };

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

type IdentityRowProps = {
  profile: GitIdentityProfile;
  isDefault: boolean;
  onEdit: () => void;
  onToggleDefault: () => void;
  onDelete?: () => void;
  isReadOnly?: boolean;
  hasBorder?: boolean;
  page: GitPageProps;
  testID?: string;
};

function IdentityRow(props: IdentityRowProps) {
  const contextMenuOpen = signal(false);
  const isMobile = () => props.page.isMobile === true;
  const descriptorOf = (provider: string) => props.page.descriptorOf?.(provider) ?? unknownProviderDescriptor(provider);
  const iconName = () => ICON_MAP.get(props.profile.icon || "branch");
  const iconProvider = () => (!iconName() && props.profile.icon ? props.page.providerDescriptor?.(props.profile.icon) : undefined);
  const noteKey = () => {
    const profile = props.profile;
    if (!isCompleteIdentity(profile)) return "settings.gitIdentities.page.incomplete" as const;
    const account = profile.account;
    if (!account || identityAccountConnected(profile, (identity) => props.page.connectedAccountIds?.(identity) ?? null)) return null;
    return unavailableAccountReason(account, props.page.listedAccounts?.(account) ?? null, descriptorOf(account.provider).auth.cliTransport) === "cli-not-in-use"
      ? ("settings.gitIdentities.page.cliAccountInactive" as const)
      : ("settings.gitIdentities.page.accountGone" as const);
  };
  const colorClass = () => COLOR_CLASS.get(props.profile.color || "") ?? "";

  const menuItems = (Item: typeof DropdownMenuItem, kind: string) => (
    <>
      <Item
        testID={part(props.testID, `${kind}-default`)}
        onSelect={props.onToggleDefault}
        label={props.isDefault ? t("settings.gitIdentities.page.actions.unsetDefault") : t("settings.gitIdentities.page.actions.setAsDefault")}
      />
      <If when={!props.isReadOnly && props.onDelete}>
        <Item testID={part(props.testID, `${kind}-delete`)} variant="destructive" icon="delete-bin" onSelect={props.onDelete} label={t("settings.common.actions.delete")} />
      </If>
    </>
  );

  return (
    <ContextMenu
      open={contextMenuOpen()}
      onOpenChange={(open) => contextMenuOpen.set(open)}
      popupClass="w-fit min-w-28"
      trigger={
        <View
          testID={props.testID}
          role="button"
          onPress={props.onEdit}
          class={cx(
            "group flex-row items-center justify-between gap-3",
            isMobile() ? "min-h-11 rounded-md px-0 py-1.5 active:bg-interactive-hover" : "px-4 py-2.5 transition-colors hover:bg-interactive-hover/30",
            !isMobile() && props.hasBorder && "border-b border-surface-subtle",
          )}
        >
          <View class="min-w-0 shrink flex-row items-center gap-3">
            {() => {
              const provider = iconProvider();
              return provider ? (
                <View class={cx("shrink-0 flex-row", colorClass())}>
                  <ProviderIcon descriptor={provider} className="h-4 w-4 shrink-0" />
                </View>
              ) : (
                <Icon name={iconName() ?? "git-branch"} class={cx("h-4 w-4 shrink-0", colorClass())} />
              );
            }}
            <View class="min-w-0 shrink">
              <View class="flex-row items-center gap-1.5">
                <Text testID={part(props.testID, "name")} class="min-w-0 shrink truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">
                  {identityDisplayName(props.profile, translate)}
                </Text>
                <If when={props.isDefault}>
                  <Text
                    testID={part(props.testID, "default")}
                    class="shrink-0 rounded border border-primary/25 bg-primary/12 px-1 pb-px text-[12px] leading-none text-primary"
                  >
                    {t("settings.gitIdentities.page.badge.default")}
                  </Text>
                </If>
              </View>
              {(() => {
                const note = props.isReadOnly ? null : noteKey();
                const detail = note ? t(note) : props.profile.userEmail;
                return detail ? (
                  <Text testID={part(props.testID, "detail")} class={cx(
                    "truncate text-[12px] leading-tight",
                    note ? "text-status-warning" : "text-muted-foreground",
                  )}>{detail}</Text>
                ) : null;
              })()}
            </View>
          </View>
          <DropdownMenu
            align="end"
            contentClass="w-fit min-w-28"
            trigger={
              <Button
                testID={part(props.testID, "more")}
                size="icon"
                variant="ghost"
                class={cx("shrink-0 opacity-100 transition-opacity pointer-fine:hidden", isMobile() ? "size-9" : "h-6 w-6 md:opacity-0 md:group-hover:opacity-100")}
              >
                <Icon name="more" class={isMobile() ? "size-4" : "h-3.5 w-3.5"} />
              </Button>
            }
          >
            {menuItems(DropdownMenuItem, "menu")}
          </DropdownMenu>
        </View>
      }
    >
      {menuItems(ContextMenuItem, "context")}
    </ContextMenu>
  );
}

export function GitPage(props: GitPageProps) {
  const identities = () => props.identities ?? EMPTY;
  const editorOpen = signal(false);
  const editorProfileId = signal<string | null>(null);
  const deleteDialogProfile = signal<GitIdentityProfile | null>(null);
  const isDeletePending = signal(false);

  props.loadIdentities?.();
  const profiles = computed(() => identities().profiles);
  const globalIdentity = computed(() => identities().globalIdentity);
  effect(() => {
    const accounts = profiles().map((profile) => profile.account);
    untracked(() => props.refreshIdentityAccounts?.(accounts));
  });

  const openEditor = (id: string | null) => {
    editorProfileId.set(id);
    editorOpen.set(true);
  };

  const toggleDefault = async (profileId: string) => {
    const next = identities().defaultGitIdentityId === profileId ? null : profileId;
    const ok = (await props.setDefaultGitIdentityId?.(next)) === true;
    if (!ok) {
      toast.error(t("settings.gitIdentities.page.toast.updateDefaultFailed"));
      return;
    }
    toast.success(next ? t("settings.gitIdentities.page.toast.defaultUpdated") : t("settings.gitIdentities.page.toast.defaultUnset"));
  };

  const confirmDelete = async () => {
    const profile = deleteDialogProfile();
    if (!profile) return;
    isDeletePending.set(true);
    const success = (await props.deleteProfile?.(profile.id)) === true;
    if (success) {
      toast.success(t("settings.gitIdentities.page.toast.profileDeleted", { name: profile.name }));
      deleteDialogProfile.set(null);
    } else {
      toast.error(t("settings.gitIdentities.page.toast.deleteProfileFailed"));
    }
    isDeletePending.set(false);
  };

  return (
    <>
      <SettingsPageLayout title={t("settings.page.git.title")} showSaveStatus namedBySidebar class="px-4 @xl:px-6 @3xl:px-12">
        <SettingsSection
          title={t("settings.gitIdentities.page.section.title")}
          headerAction={
            <Button testID={part(props.testID, "new")} size="sm" variant="outline" onPress={() => openEditor("new")}>
              <Icon name="add" class="me-1 size-4" />
              <Text>{t("settings.common.badge.new")}</Text>
            </Button>
          }
          settingsItem="git.identities"
        >
          <View testID={props.testID} class={cx("flex-col", props.isMobile !== true && "overflow-hidden rounded-lg bg-surface-elevated/70")}>
            <If when={globalIdentity()}>
              {(identity) => (
                <IdentityRow
                  testID={part(props.testID, "row-global")}
                  page={props}
                  profile={identity()}
                  isDefault={identities().defaultGitIdentityId === "global"}
                  onEdit={() => openEditor("global")}
                  onToggleDefault={() => void toggleDefault("global")}
                  isReadOnly
                  hasBorder={profiles().length > 0}
                />
              )}
            </If>
            <Each of={profiles()} key={(profile) => profile.id}>
              {(profile, index) => (
                <IdentityRow
                  testID={part(props.testID, `row-${profile().id}`)}
                  page={props}
                  profile={profile()}
                  isDefault={identities().defaultGitIdentityId === profile().id}
                  onEdit={() => openEditor(profile().id)}
                  onToggleDefault={() => void toggleDefault(profile().id)}
                  onDelete={() => deleteDialogProfile.set(profile())}
                  hasBorder={index() < profiles().length - 1}
                />
              )}
            </Each>
            <If when={!globalIdentity() && profiles().length === 0}>
              <View testID={part(props.testID, "empty")} class="items-center px-4 py-8 text-muted-foreground">
                <Icon name="shield-keyhole" class="mb-2 h-8 w-8 opacity-40" />
                <Text class="text-center text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">{t("settings.gitIdentities.page.empty.title")}</Text>
                <Text class="mt-1 text-center text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] opacity-75">{t("settings.gitIdentities.page.empty.description")}</Text>
              </View>
            </If>
          </View>
        </SettingsSection>
        <GitSettings showGitignored={props.showGitignored} setFilesViewShowGitignored={props.setFilesViewShowGitignored} />
      </SettingsPageLayout>

      <GitIdentityEditorDialog
        getProfileById={props.editor?.getProfileById}
        createProfile={props.editor?.createProfile}
        updateProfile={props.editor?.updateProfile}
        accountOptions={props.editor?.accountOptions}
        refreshAccounts={props.editor?.refreshAccounts}
        providers={props.editor?.providers}
        git={props.editor?.git}
        deleteProfile={props.deleteProfile}
        open={editorOpen()}
        onOpenChange={(open: boolean) => editorOpen.set(open)}
        profileId={editorProfileId()}
      />

      <Dialog
        open={deleteDialogProfile() !== null}
        onOpenChange={(open) => {
          if (!open && !isDeletePending()) deleteDialogProfile.set(null);
        }}
      >
        <DialogContent testID={part(props.testID, "delete-dialog")} class="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("settings.gitIdentities.page.deleteDialog.title")}</DialogTitle>
            <DialogDescription>{t("settings.gitIdentities.page.deleteDialog.description", { name: deleteDialogProfile()?.name ?? "" })}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              testID={part(props.testID, "delete-cancel")}
              size="sm"
              variant="ghost"
              onPress={() => deleteDialogProfile.set(null)}
              disabled={isDeletePending()}
              label={t("settings.common.actions.cancel")}
            />
            <Button
              testID={part(props.testID, "delete-confirm")}
              size="sm"
              variant="destructive"
              onPress={() => void confirmDelete()}
              disabled={isDeletePending()}
              label={t("settings.common.actions.delete")}
            />
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
