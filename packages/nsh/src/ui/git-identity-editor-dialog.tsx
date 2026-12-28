import { effect, signal, Text, untracked, View, windowSize } from "nsh";
import type { InputRef, JSX } from "nsh";

import type { GitIdentityProfile } from "@/lib/api/git-identity";
import type { GitIdentityTransport } from "@/lib/api/types";
import type { buildManagedAccountOptions } from "@/lib/source-control/identity";
import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";

import { t, translate } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { cx } from "./class-names";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { DropdownMenu } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { Input } from "./input/input";
import { ManagedSshCredentials } from "./managed-ssh-credentials";
import type { ManagedSshGit } from "./managed-ssh-credentials";
import { ProviderIcon } from "./provider-icon";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Select } from "./select";
import { SETTINGS_FIELD_LABEL_CLASS, SETTINGS_HELPER_CLASS, SettingsChipGroup, SettingsStackedField } from "./settings-section";
import { SettingsInfoHint } from "./settings-info-hint";
import { toast } from "./toast";

export type GitIdentityAccountOption = ReturnType<typeof buildManagedAccountOptions>[number];
export type GitIdentityProfileDraft = Omit<GitIdentityProfile, "id"> & { id?: string };

export type GitIdentityEditorDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  profileId: string | null;
  getProfileById?: (id: string) => GitIdentityProfile | undefined;
  createProfile?: (profile: GitIdentityProfileDraft) => Promise<boolean>;
  updateProfile?: (id: string, profile: GitIdentityProfileDraft) => Promise<boolean>;
  deleteProfile?: (id: string) => Promise<boolean>;
  accountOptions?: readonly GitIdentityAccountOption[];
  refreshAccounts?: () => void;
  providers?: readonly SourceControlProviderDescriptor[];
  git?: ManagedSshGit;
  testID?: string;
};

const NO_ACCOUNT = "__none__";

const accountOptionKey = (account: NonNullable<GitIdentityProfile["account"]>): string =>
  JSON.stringify([account.provider, account.instance, account.accountId]);

const AUTH_METHODS = [
  { method: "system", icon: "computer", labelKey: "settings.gitIdentities.editor.auth.system", hintKey: "settings.gitIdentities.editor.auth.systemHint" },
  { method: "account", icon: "user-3", labelKey: "settings.gitIdentities.editor.auth.account", hintKey: "settings.gitIdentities.editor.auth.accountHint" },
  { method: "ssh", icon: "lock", labelKey: "settings.gitIdentities.editor.auth.ssh", hintKey: "settings.gitIdentities.editor.auth.sshHint" },
  { method: "anonymous", icon: "global", labelKey: "settings.gitIdentities.editor.auth.anonymous", hintKey: "settings.gitIdentities.editor.auth.anonymousHint" },
] as const satisfies ReadonlyArray<{ method: GitIdentityTransport; icon: IconName; labelKey: I18nKey; hintKey: I18nKey }>;

const PROFILE_COLORS = [
  { key: "keyword", labelKey: "settings.gitIdentities.editor.color.green", fill: "bg-syntax-keyword", text: "text-syntax-keyword" },
  { key: "error", labelKey: "settings.gitIdentities.editor.color.red", fill: "bg-status-error", text: "text-status-error" },
  { key: "string", labelKey: "settings.gitIdentities.editor.color.cyan", fill: "bg-syntax-string", text: "text-syntax-string" },
  { key: "function", labelKey: "settings.gitIdentities.editor.color.orange", fill: "bg-syntax-function", text: "text-syntax-function" },
  { key: "type", labelKey: "settings.gitIdentities.editor.color.yellow", fill: "bg-syntax-type", text: "text-syntax-type" },
] as const satisfies ReadonlyArray<{ key: string; labelKey: I18nKey; fill: string; text: string }>;

const PROFILE_ICONS = [
  { key: "branch", icon: "git-branch", labelKey: "settings.gitIdentities.editor.icon.branch" },
  { key: "briefcase", icon: "briefcase", labelKey: "settings.gitIdentities.editor.icon.work" },
  { key: "house", icon: "home", labelKey: "settings.gitIdentities.editor.icon.personal" },
  { key: "graduation", icon: "graduation-cap", labelKey: "settings.gitIdentities.editor.icon.school" },
  { key: "code", icon: "code", labelKey: "settings.gitIdentities.editor.icon.code" },
] as const satisfies ReadonlyArray<{ key: string; icon: IconName; labelKey: I18nKey }>;

type IconChoice = { key: string; label: string; mark: (className: string) => JSX.Element };

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

function EditorRow(props: { label: string; info?: string; children: JSX.Element; testID?: string }) {
  return (
    <View testID={props.testID} class="flex-col gap-1.5 @md:flex-row @md:items-start @md:gap-4">
      <View class="shrink-0 flex-row items-center gap-1.5 @md:h-8 @md:w-32">
        <Text class={cx(SETTINGS_FIELD_LABEL_CLASS, "min-w-0 shrink")}>{props.label}</Text>
        {props.info != null ? <SettingsInfoHint contentClassName="max-w-xs">{props.info}</SettingsInfoHint> : null}
      </View>
      <View class="min-w-0 flex-row items-center gap-2 @md:flex-1">{props.children}</View>
    </View>
  );
}

export function GitIdentityEditorDialog(props: GitIdentityEditorDialogProps) {
  const id = props.testID;
  const selectedProfile = signal<GitIdentityProfile | null>(null);
  const name = signal("");
  const userName = signal("");
  const userEmail = signal("");
  const signCommits = signal(false);
  const signingKey = signal("");
  const color = signal("keyword");
  const icon = signal("branch");
  const accountKey = signal(NO_ACCOUNT);
  const method = signal<GitIdentityTransport>("system");
  const sshCredentialId = signal("");
  const sshSelection = {
    get value() {
      return sshCredentialId();
    },
    onChange: (next: string) => sshCredentialId.set(next),
  };
  let nameField: InputRef | null = null;
  const isSaving = signal(false);
  const isDeleteDialogOpen = signal(false);
  const isDeleting = signal(false);

  const isNewProfile = () => props.profileId === "new";
  const isGlobalProfile = () => props.profileId === "global";

  effect(() => {
    if (props.open && !isGlobalProfile()) untracked(() => props.refreshAccounts?.());
  });

  effect(() => {
    if (!props.open) return;
    const profileId = props.profileId;
    untracked(() => {
      const profile = profileId && !isNewProfile() ? props.getProfileById?.(profileId) ?? null : null;
      selectedProfile.set(profile);
      if (isNewProfile()) {
        name.set("");
        userName.set("");
        userEmail.set("");
        signCommits.set(false);
        signingKey.set("");
        color.set("keyword");
        icon.set("branch");
        accountKey.set(NO_ACCOUNT);
        method.set("system");
        sshCredentialId.set("");
      } else if (profile) {
        name.set(profile.name);
        userName.set(profile.userName);
        userEmail.set(profile.userEmail);
        signCommits.set(profile.signCommits === true);
        signingKey.set(profile.signingKey || "");
        color.set(profile.color || "keyword");
        icon.set(profile.icon || "branch");
        accountKey.set(profile.account ? accountOptionKey(profile.account) : NO_ACCOUNT);
        method.set(profile.transport ?? "system");
        sshCredentialId.set(profile.sshCredentialId ?? "");
      }
    });
  });

  const accountOptions = () => props.accountOptions ?? [];
  const selectedAccount = () => accountOptions().find((option) => option.key === accountKey()) ?? null;
  const storedAccount = () => {
    const account = selectedProfile()?.account;
    return account && accountKey() === accountOptionKey(account) ? account : null;
  };
  const accountReference = () => selectedAccount()?.reference ?? storedAccount();

  const handleSave = async () => {
    const transport = method();
    const creating = isNewProfile();
    if (!userName().trim() || !userEmail().trim()) {
      toast.error(t("settings.gitIdentities.editor.toast.userNameEmailRequired"));
      return;
    }
    if (signCommits() && !signingKey().trim()) {
      toast.error(t("settings.gitIdentities.editor.toast.signingKeyRequired"));
      return;
    }
    if (transport === "account" && !accountReference()) {
      toast.error(t("settings.gitIdentities.editor.toast.accountRequired"));
      return;
    }
    if (transport === "ssh" && !sshCredentialId().trim()) {
      toast.error(t("settings.gitIdentities.editor.toast.sshKeyRequired"));
      return;
    }
    isSaving.set(true);
    try {
      const profileData: GitIdentityProfileDraft = {
        name: name().trim() || userName().trim(),
        userName: userName().trim(),
        userEmail: userEmail().trim(),
        account: accountReference(),
        transport,
        signCommits: signCommits(),
        signingKey: signingKey().trim() || null,
        color: color(),
        icon: icon(),
      };
      if (transport === "ssh") profileData.sshCredentialId = sshCredentialId().trim();
      let success: boolean;
      if (creating) success = (await props.createProfile?.(profileData)) === true;
      else if (props.profileId) success = (await props.updateProfile?.(props.profileId, profileData)) === true;
      else return;
      if (success) {
        toast.success(creating ? t("settings.gitIdentities.editor.toast.profileCreated") : t("settings.gitIdentities.editor.toast.profileUpdated"));
        props.onOpenChange(false);
      } else {
        toast.error(creating ? t("settings.gitIdentities.editor.toast.createProfileFailed") : t("settings.gitIdentities.editor.toast.updateProfileFailed"));
      }
    } catch {
      toast.error(t("settings.gitIdentities.editor.toast.saveUnexpectedError"));
    } finally {
      isSaving.set(false);
    }
  };

  const handleConfirmDelete = async () => {
    const profileId = props.profileId;
    if (!profileId || isNewProfile()) return;
    isDeleting.set(true);
    try {
      const success = (await props.deleteProfile?.(profileId)) === true;
      if (success) {
        toast.success(t("settings.gitIdentities.editor.toast.profileDeleted"));
        isDeleteDialogOpen.set(false);
        props.onOpenChange(false);
      } else {
        toast.error(t("settings.gitIdentities.editor.toast.deleteProfileFailed"));
      }
    } catch {
      toast.error(t("settings.gitIdentities.editor.toast.deleteUnexpectedError"));
    } finally {
      isDeleting.set(false);
    }
  };

  const currentColor = () => PROFILE_COLORS.find((entry) => entry.key === color()) ?? PROFILE_COLORS[0];
  const iconChoices = (): IconChoice[] => [
    ...PROFILE_ICONS.map((entry) => ({ key: entry.key, label: translate(entry.labelKey), mark: (className: string) => <Icon name={entry.icon} class={className} /> })),
    ...(props.providers ?? []).map((descriptor) => ({
      key: descriptor.id,
      label: descriptor.label,
      mark: (className: string) => <ProviderIcon descriptor={descriptor} className={className} />,
    })),
  ];
  const currentIcon = () => iconChoices().find((entry) => entry.key === icon()) ?? iconChoices()[0];
  const methodHint = () => translate(AUTH_METHODS.find((entry) => entry.method === method())?.hintKey ?? "settings.gitIdentities.editor.auth.systemHint");

  const title = () =>
    isNewProfile()
      ? t("settings.gitIdentities.editor.title.newIdentity")
      : isGlobalProfile()
        ? t("settings.gitIdentities.editor.title.globalIdentity")
        : selectedProfile()?.name || t("settings.gitIdentities.editor.title.editIdentity");

  const appearance = () => (
    <DropdownMenu
      testID={part(id, "appearance-menu")}
      align="start"
      contentClass="w-64 p-3"
      trigger={
        <Button
          testID={part(id, "appearance")}
          variant="outline"
          size="icon"
          class="shrink-0"
          accessibilityLabel={t("settings.gitIdentities.editor.appearance.aria")}
          tooltip={<Text>{t("settings.gitIdentities.editor.appearance.aria")}</Text>}
        >
          <View class={currentColor().text}>{currentIcon().mark("size-4")}</View>
        </Button>
      }
    >
      <View class="flex-col gap-3">
        <View class="flex-col gap-2">
          <Text class={SETTINGS_FIELD_LABEL_CLASS}>{t("settings.gitIdentities.editor.field.color")}</Text>
          <View class="flex-row items-center gap-2.5">
            {PROFILE_COLORS.map((entry) => (
              <View
                testID={part(id, `color-${entry.key}`)}
                role="button"
                accessibilityLabel={translate(entry.labelKey)}
                accessibilityState={{ pressed: color() === entry.key }}
                tooltip={<Text>{translate(entry.labelKey)}</Text>}
                onPress={() => color.set(entry.key)}
                class={cx(
                  "size-6 shrink-0 rounded-full transition-shadow",
                  entry.fill,
                  color() === entry.key && "ring-2 ring-foreground ring-offset-2 ring-offset-background",
                )}
              />
            ))}
          </View>
        </View>
        <View class="flex-col gap-2">
          <Text class={SETTINGS_FIELD_LABEL_CLASS}>{t("settings.gitIdentities.editor.field.icon")}</Text>
          <View class="grid grid-cols-7 gap-1">
            <Each of={iconChoices()} key={(entry) => entry.key}>{(entry) => {
              const selected = () => icon() === entry().key;
              return (
                <View
                  testID={part(id, `icon-${entry().key}`)}
                  role="button"
                  accessibilityLabel={entry().label}
                  accessibilityState={{ pressed: selected() }}
                  tooltip={<Text>{entry().label}</Text>}
                  onPress={() => icon.set(entry().key)}
                  class={cx(
                    "size-8 items-center justify-center rounded-md",
                    selected() ? "bg-interactive-selection" : "text-muted-foreground hover:bg-interactive-hover hover:text-foreground",
                  )}
                >
                  <View class={selected() ? currentColor().text : ""}>{entry().mark("size-4")}</View>
                </View>
              );
            }}</Each>
          </View>
        </View>
      </View>
    </DropdownMenu>
  );

  const accountSelectOptions = () => [
    ...accountOptions().map((option) => ({ value: option.key, title: option.label })),
    { value: NO_ACCOUNT, title: t("settings.gitIdentities.editor.field.accountNone") },
  ];

  return (
    <>
      <Dialog open={props.open} onOpenChange={props.onOpenChange}>
        <DialogContent ownScroll testID={part(id, "dialog")} class={`max-w-xl max-h-[${Math.round(windowSize().height * 0.85)}px] p-0`} initialFocus={() => (isGlobalProfile() ? null : nameField)}>
          <ScrollableOverlay outerClass="min-h-0 shrink" contentClass="gap-4 p-5" reserveScrollbar={false} disableHorizontal>
            <DialogHeader>
              <DialogTitle testID={part(id, "title")}>{title()}</DialogTitle>
              <If when={isGlobalProfile()}>
                <DialogDescription testID={part(id, "description")}>{t("settings.gitIdentities.editor.description.globalReadOnly")}</DialogDescription>
              </If>
            </DialogHeader>

            <View class="@container flex-col gap-6">
              <If when={!isGlobalProfile()}>
                <View class="flex-row items-center gap-2">
                  {appearance()}
                  <Input
                    testID={part(id, "name")}
                    inputRef={(node) => { nameField = node; }}
                    value={name()}
                    onChange={(next) => name.set(next)}
                    placeholder={t("settings.gitIdentities.editor.field.profileNamePlaceholder")}
                    label={t("settings.gitIdentities.editor.field.profileName")}
                    class="min-w-0 flex-1"
                  />
                </View>
              </If>

              <View class="flex-col gap-3">
                <EditorRow testID={part(id, "user-name-row")} label={t("settings.gitIdentities.editor.field.userName")} info={t("settings.gitIdentities.editor.field.userNameTooltip")}>
                  <Input
                    testID={part(id, "user-name")}
                    value={userName()}
                    onChange={(next) => userName.set(next)}
                    placeholder={t("settings.gitIdentities.editor.field.userNamePlaceholder")}
                    label={t("settings.gitIdentities.editor.field.userName")}
                    disabled={isGlobalProfile()}
                    class="min-w-0 flex-1"
                  />
                </EditorRow>
                <EditorRow testID={part(id, "email-row")} label={t("settings.gitIdentities.editor.field.emailAddress")} info={t("settings.gitIdentities.editor.field.emailAddressTooltip")}>
                  <Input
                    testID={part(id, "email")}
                    value={userEmail()}
                    onChange={(next) => userEmail.set(next)}
                    placeholder={t("settings.gitIdentities.editor.field.emailAddressPlaceholder")}
                    label={t("settings.gitIdentities.editor.field.emailAddress")}
                    disabled={isGlobalProfile()}
                    class="min-w-0 flex-1"
                  />
                </EditorRow>
                <If when={!isGlobalProfile()}>
                  <EditorRow testID={part(id, "signing-row")} label={t("settings.gitIdentities.editor.section.commitSigning")}>
                    <Checkbox
                      testID={part(id, "sign")}
                      checked={signCommits()}
                      onChange={(next) => signCommits.set(next)}
                      ariaLabel={t("settings.gitIdentities.editor.field.signCommits")}
                    />
                    <Input
                      testID={part(id, "signing-key")}
                      value={signingKey()}
                      onChange={(next) => signingKey.set(next)}
                      placeholder={t("settings.gitIdentities.editor.field.signingKeyPlaceholder")}
                      label={t("settings.gitIdentities.editor.field.signingKey")}
                      disabled={!signCommits()}
                      class="min-w-0 flex-1"
                      inputClass="font-mono text-[12px]"
                    />
                  </EditorRow>
                </If>
              </View>

              <If when={!isGlobalProfile()}>
                <View class="flex-col gap-3">
                  <EditorRow testID={part(id, "account-row")} label={t("settings.gitIdentities.editor.field.account")}>
                    <Select
                      testID={part(id, "account")}
                      label={t("settings.gitIdentities.editor.field.account")}
                      options={accountSelectOptions()}
                      value={accountKey()}
                      onValueChange={(next) => accountKey.set(next)}
                      fitContent
                      popupClass="sm:w-[480px] max-w-full"
                      triggerClass="min-w-0 max-w-full"
                      renderValue={() => (
                        <Text class="truncate">
                          {selectedAccount()?.label ?? storedAccount()?.instance ?? t("settings.gitIdentities.editor.field.accountNone")}
                        </Text>
                      )}
                    />
                  </EditorRow>

                  <EditorRow testID={part(id, "auth-row")} label={t("settings.gitIdentities.editor.auth.label")} info={methodHint()}>
                    <SettingsChipGroup
                      testID={part(id, "auth")}
                      value={method()}
                      accessibilityLabel={t("settings.gitIdentities.editor.auth.label")}
                      onChange={(next: GitIdentityTransport) => {
                        method.set(next);
                        if (next !== "ssh") sshCredentialId.set("");
                      }}
                      options={AUTH_METHODS.map((entry) => ({
                        value: entry.method,
                        icon: entry.icon,
                        label: translate(entry.labelKey),
                        tooltip: translate(entry.hintKey),
                      }))}
                    />
                  </EditorRow>

                  <EditorRow testID={part(id, "ssh-row")} label={t("settings.gitIdentities.editor.field.sshKey")} info={t("settings.sourceControl.ssh.hostSetupHint")}>
                    <If
                      when={method() === "ssh"}
                      else={
                        <View class="min-w-0 flex-1 flex-col gap-2">
                          <SettingsStackedField label={t("settings.sourceControl.ssh.passphrase")} info={t("settings.sourceControl.ssh.passphraseHint")}>
                            <Input value="" masked label={t("settings.sourceControl.ssh.passphrase")} disabled class="h-8 rounded-md px-3" />
                          </SettingsStackedField>
                          <View class="min-w-0 flex-row items-center gap-2">
                            <Select
                              label={t("settings.gitIdentities.editor.field.sshKey")}
                              options={[]}
                              value=""
                              disabled
                              placeholder={t("settings.sourceControl.ssh.title")}
                              triggerClass="min-w-0 max-w-full"
                            />
                            <Button size="sm" variant="outline" class="shrink-0" disabled label={t("settings.sourceControl.ssh.discover")} />
                          </View>
                          <Text accessibilityElementsHidden class={`${SETTINGS_HELPER_CLASS} min-h-[1.125rem]`}>
                            {""}
                          </Text>
                        </View>
                      }
                    >
                      <ManagedSshCredentials testID={part(id, "ssh")} git={props.git} selection={sshSelection} />
                    </If>
                  </EditorRow>
                </View>
              </If>
            </View>

            <DialogFooter class="sm:justify-between">
              <If
                when={!isGlobalProfile() && !isNewProfile()}
                else={
                  <View />
                }
              >
                <Button
                  testID={part(id, "delete")}
                  variant="ghost"
                  size="sm"
                  class="text-status-error"
                  onPress={() => isDeleteDialogOpen.set(true)}
                  label={t("settings.common.actions.delete")}
                />
              </If>
              <View class="flex-col-reverse gap-2 sm:flex-row">
                <Button
                  testID={part(id, "cancel")}
                  variant="outline"
                  size="sm"
                  onPress={() => props.onOpenChange(false)}
                  label={isGlobalProfile() ? t("settings.gitIdentities.editor.actions.close") : t("settings.common.actions.cancel")}
                />
                <If when={!isGlobalProfile()}>
                  <Button
                    testID={part(id, "save")}
                    size="sm"
                    onPress={() => void handleSave()}
                    disabled={isSaving()}
                    label={
                      isSaving()
                        ? t("settings.common.actions.saving")
                        : isNewProfile()
                          ? t("settings.gitIdentities.editor.actions.create")
                          : t("settings.gitIdentities.editor.actions.save")
                    }
                  />
                </If>
              </View>
            </DialogFooter>
          </ScrollableOverlay>
        </DialogContent>
      </Dialog>

      <Dialog
        open={isDeleteDialogOpen()}
        onOpenChange={(next) => {
          if (!isDeleting()) isDeleteDialogOpen.set(next);
        }}
      >
        <DialogContent testID={part(id, "delete-dialog")} class="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("settings.gitIdentities.page.deleteDialog.title")}</DialogTitle>
            <DialogDescription>
              {t("settings.gitIdentities.page.deleteDialog.description", { name: selectedProfile()?.name || name() })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              testID={part(id, "delete-cancel")}
              size="sm"
              variant="ghost"
              onPress={() => isDeleteDialogOpen.set(false)}
              disabled={isDeleting()}
              label={t("settings.common.actions.cancel")}
            />
            <Button
              testID={part(id, "delete-confirm")}
              size="sm"
              variant="destructive"
              onPress={() => void handleConfirmDelete()}
              disabled={isDeleting()}
              label={t("settings.common.actions.delete")}
            />
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
