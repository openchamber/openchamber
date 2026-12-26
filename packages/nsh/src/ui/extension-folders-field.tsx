import { signal, Text, untracked, View } from "nsh";

import { isFullFolderPath } from "@/lib/guests/folders";
import type { InstalledGuest } from "@/lib/guests/types";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { rowTooltip } from "./row-tooltip";
import {
  SETTINGS_CONTROL_CLUSTER_CLASS,
  SETTINGS_HELPER_CLASS,
  SettingsSection,
  SettingsStackedField,
} from "./settings-section";
import { toast } from "./toast";

const FOLDER_PLACEHOLDER = "~/projects/work";

const LTR = { writingDirection: "ltr" } as const;

export type DirectoryAccessResult = { success: boolean; path?: string };

type FoldersFieldProps = {
  folders: readonly string[];
  disabled?: boolean;
  onChange: (folders: string[]) => void;
  formatPath?: (path: string) => string;
  canRequestNativeDirectoryAccess?: boolean;
  requestDirectoryAccess?: () => Promise<DirectoryAccessResult>;
  testID?: string;
};

type HeldDraftProps = { draft: string; onDraftChange: (draft: string) => void };

function ExtensionFoldersField(props: FoldersFieldProps & Partial<HeldDraftProps>) {
  const ownDraft = signal("");
  const draft = () => props.draft ?? ownDraft();
  const setDraft = (value: string) => (props.onDraftChange ? props.onDraftChange(value) : ownDraft.set(value));
  const shown = (folder: string) => (props.formatPath ? props.formatPath(folder) : folder);
  const nativePaths = () => props.canRequestNativeDirectoryAccess === true;
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);

  const add = (value: string) => {
    const folder = value.trim();
    if (!isFullFolderPath(folder)) return;
    setDraft("");
    if (!props.folders.includes(folder)) props.onChange([...props.folders, folder]);
  };

  const browse = async () => {
    const result = await props.requestDirectoryAccess?.();
    if (result?.success && result.path) add(result.path);
  };

  return (
    <View testID={props.testID} class="min-w-0 shrink flex-col gap-2">
      <If when={props.folders.length === 0}>
        <Text testID={part("everywhere")} class={SETTINGS_HELPER_CLASS}>{t("settings.extensions.folders.everywhere")}</Text>
      </If>
      <If when={!(props.folders.length === 0)}>
        <View class="flex-col gap-1">
          <Each of={props.folders} key={(folder) => folder}>{(item, index) => {
            const folder = untracked(item);
            return (
            <View testID={part(`folder-${index()}`)} class="min-w-0 flex-row items-center gap-1">
              <Text
                testID={part(`folder-${index()}-path`)}
                style={LTR}
                class="min-w-0 shrink truncate whitespace-nowrap font-mono text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground"
                tooltip={rowTooltip(folder)}
              >
                {shown(folder)}
              </Text>
              <Button
                testID={part(`folder-${index()}-remove`)}
                variant="ghost"
                size="icon"
                class="h-6 w-6 shrink-0 text-muted-foreground hover:text-foreground"
                disabled={props.disabled}
                accessibilityLabel={t("settings.extensions.folders.remove.aria", { folder: shown(folder) })}
                onPress={() => props.onChange(props.folders.filter((entry) => entry !== folder))}
              >
                <Icon name="close" class="size-3.5" />
              </Button>
            </View>
            );
          }}</Each>
        </View>
      </If>
      <View class={cx(SETTINGS_CONTROL_CLUSTER_CLASS, "flex-row items-center gap-2")}>
        <View
          class={cx(
            "relative min-w-0 shrink grow flex-row items-center",
            nativePaths() ? "w-[223px] max-[1025px]:pointer-coarse:w-[254px]" : "w-[203px] max-[1025px]:pointer-coarse:w-[234px]",
          )}
        >
          <Input
            testID={part("input")}
            value={draft()}
            onChange={setDraft}
            onSubmit={() => add(draft())}
            placeholder={FOLDER_PLACEHOLDER}
            label={t("settings.extensions.folders.input.aria")}
            class={cx("h-8 min-w-0 flex-1 rounded-md ps-3 font-mono", nativePaths() ? "pe-8" : "pe-3")}
            disabled={props.disabled}
          />
          <If when={nativePaths()}>
            <Button
              testID={part("browse")}
              variant="ghost"
              size="icon"
              class="absolute end-1 top-1/2 -mt-3 h-6 w-6 text-muted-foreground hover:text-foreground"
              accessibilityLabel={t("settings.extensions.folders.browse.aria")}
              disabled={props.disabled}
              onPress={() => void browse()}
            >
              <Icon name="folder" class="h-4 w-4" />
            </Button>
          </If>
        </View>
        <Button
          testID={part("add")}
          variant="outline"
          disabled={props.disabled === true || !isFullFolderPath(draft())}
          onPress={() => add(draft())}
          label={t("settings.extensions.folders.add")}
        />
      </View>
    </View>
  );
}

export type ExtensionFoldersSectionProps = {
  guest: InstalledGuest;
  busy: boolean;
  setGuestFolders?: (id: string, folders: readonly string[]) => Promise<boolean>;
  reloadGuestCatalog?: () => Promise<void>;
  formatPath?: (path: string) => string;
  canRequestNativeDirectoryAccess?: boolean;
  requestDirectoryAccess?: () => Promise<DirectoryAccessResult>;
  testID?: string;
};

export function ExtensionFoldersSection(props: ExtensionFoldersSectionProps) {
  const saving = signal(false);

  const save = async (folders: string[]) => {
    saving.set(true);
    const ok = props.setGuestFolders ? await props.setGuestFolders(props.guest.id, folders) : false;
    if (!ok) {
      saving.set(false);
      toast.error(t("settings.extensions.folders.toast.failed"));
      return;
    }
    await props.reloadGuestCatalog?.();
    saving.set(false);
  };

  return (
    <SettingsSection testID={props.testID} title={t("settings.extensions.folders.title")} info={t("settings.extensions.folders.info")}>
      <ExtensionFoldersField
        testID={props.testID ? `${props.testID}-field` : undefined}
        folders={props.guest.folders ?? []}
        disabled={props.busy || saving()}
        onChange={(folders) => void save(folders)}
        formatPath={props.formatPath}
        canRequestNativeDirectoryAccess={props.canRequestNativeDirectoryAccess}
        requestDirectoryAccess={props.requestDirectoryAccess}
      />
    </SettingsSection>
  );
}

export type ExtensionInstallFoldersProps = FoldersFieldProps & HeldDraftProps;

export function ExtensionInstallFolders(props: ExtensionInstallFoldersProps) {
  return (
    <SettingsStackedField
      testID={props.testID}
      label={t("settings.extensions.folders.title")}
      info={t("settings.extensions.folders.info")}
      controlClass="w-full max-w-none"
    >
      <ExtensionFoldersField {...props} testID={props.testID ? `${props.testID}-field` : undefined} />
    </SettingsStackedField>
  );
}
