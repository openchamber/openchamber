import { cleanup, computed, keymap, signal, Text, View } from "nsh";

import { configEntryRuntimeTarget, pluginFileRuntimeTarget } from "@/components/sections/plugins/pluginLoadState";
import type { PluginDraft, PluginEntry, PluginFile } from "@/stores/usePluginsStore";

import { t } from "../lib/i18n";
import { AddPluginDialog } from "./add-plugin-dialog";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { PluginStatusBanner } from "./plugin-status-banner";
import { PluginsGrid } from "./plugins-grid";
import type { PluginDeleteTarget } from "./plugins-grid";
import { RegistryBanner } from "./registry-banner";
import { SettingsBackButton } from "./settings-cards";
import { SettingsPageLayout } from "./settings-page-layout";
import { SettingsSection } from "./settings-section";
import { Textarea } from "./textarea";

type Editor =
  | { kind: "grid" }
  | { kind: "loading" }
  | { kind: "failed"; file: PluginFile }
  | { kind: "file"; file: PluginFile; draft: PluginDraft; loading: boolean; blockedByConfig?: boolean }
  | { kind: "entry"; entry: PluginEntry; draft: PluginDraft; registryKey?: string | null; blockedByConfig?: boolean };

export type PluginsPageProps = {
  editor?: Editor;
  onSelect?: (id: string | null) => void;
  setDraft?: (draft: PluginDraft) => void;
  requestSave?: (editor: Extract<Editor, { kind: "entry" | "file" }>) => void;
  deletePlugin?: (target: PluginDeleteTarget) => Promise<{ ok: boolean; message?: string }>;
  notify?: (tone: "success" | "error", message: string) => void;
  subscribeOpenAdd?: (open: () => void) => () => void;
  gridProps?: Omit<Parameters<typeof PluginsGrid>[0], "onAdd" | "onDelete">;
  addProps?: Omit<Parameters<typeof AddPluginDialog>[0], "open" | "onOpenChange">;
  statusProps?: Omit<Parameters<typeof PluginStatusBanner>[0], "target" | "name">;
  registryProps?: Omit<Parameters<typeof RegistryBanner>[0], "entryId" | "registryKey">;
  testID?: string;
};

function optionsValid(text: string): boolean {
  if (!text.trim()) return true;
  try {
    const value: unknown = JSON.parse(text);
    return value !== null && Object.getPrototypeOf(value) === Object.prototype;
  } catch {
    return false;
  }
}

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const badgeClass = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] rounded-full px-2 py-0.5 bg-surface-elevated border border-interactive-border";

export function PluginsPage(props: PluginsPageProps = {}) {
  const add = signal(false);
  const target = signal<PluginDeleteTarget | null>(null);
  const deleting = signal(false);
  const editor = () => props.editor ?? { kind: "grid" };
  const id = (part: string) => `${props.testID ?? "plugins-page"}-${part}`;
  const openAdd = () => add.set(true);
  const unsubscribe = props.subscribeOpenAdd?.(openAdd);
  if (unsubscribe) cleanup(unsubscribe);

  const save = () => {
    const current = editor();
    if (current.kind === "entry" || current.kind === "file") props.requestSave?.(current);
  };
  const change = (field: "spec" | "optionsJson" | "content", value: string) => {
    const current = editor();
    if (current.kind === "entry" || current.kind === "file") props.setDraft?.({ ...current.draft, [field]: value });
  };
  const remove = async () => {
    const item = target();
    if (!item || deleting()) return;
    deleting.set(true);
    try {
      const result = await props.deletePlugin?.(item);
      if (result?.ok) props.notify?.("success", result.message || t("settings.plugins.sidebar.toast.deleted", { name: item.label }));
      else props.notify?.("error", t("settings.plugins.sidebar.toast.deleteFailed"));
    } catch {
      props.notify?.("error", t("settings.plugins.sidebar.toast.deleteFailed"));
    } finally {
      target.set(null);
      deleting.set(false);
    }
  };

  const back = () => <SettingsBackButton testID={id("back")} label={t("settings.plugins.page.back")} onClick={() => props.onSelect?.(null)} />;
  const askDelete = () => {
    const current = editor();
    if (current.kind === "entry") target.set({ kind: "entry", id: current.entry.id, label: current.entry.spec });
    if (current.kind === "file") target.set({ kind: "file", id: current.file.id, label: current.file.fileName });
  };
  const deleteButton = () => <Button testID={id("delete")} variant="ghost" size="xs" class="!font-normal text-status-error hover:text-status-error" onPress={askDelete}>
    <Icon name="delete-bin" class="size-3.5" /><Text>{t("settings.common.actions.delete")}</Text>
  </Button>;
  const dialogs = () => <>
    <AddPluginDialog {...props.addProps} open={add()} onOpenChange={add.set} />
    <Dialog open={target() !== null} onOpenChange={(open) => { if (!open && !deleting()) target.set(null); }}>
      <DialogContent testID={id("confirm")} class="max-w-md" closeOnEscape={!deleting()} closeOnBackdropPress={!deleting()} showCloseButton={!deleting()}>
        <DialogHeader>
          <DialogTitle>{t("settings.plugins.sidebar.deleteDialog.title")}</DialogTitle>
          <DialogDescription>{t("settings.plugins.sidebar.deleteDialog.description", { name: target()?.label ?? "" })}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button testID={id("cancel")} size="sm" variant="ghost" disabled={deleting()} onPress={() => target.set(null)}>
            <Text>{t("settings.common.actions.cancel")}</Text>
          </Button>
          <Button testID={id("remove")} size="sm" variant="destructive" disabled={deleting()} onPress={() => void remove()}>
            <Text>{deleting() ? t("settings.plugins.sidebar.actions.deleting") : t("settings.common.actions.delete")}</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
  const blocked = (show: boolean | undefined) => show
    ? <Text testID={id("blocked")} class={`${META} text-muted-foreground`}>{t("settings.plugins.switch.blockedByConfig")}</Text> : null;
  const bindFileSave = () => {
    return keymap.bind("mod+enter", save, { when: "always" });
  };
  const release = signal<(() => void) | null>(null);
  cleanup(() => release()?.());

  const kind = computed(() => editor().kind);
  const entryEditor = computed<Extract<Editor, { kind: "entry" }> | null>((previous) => {
    const current = editor();
    return current.kind === "entry" ? current : previous ?? null;
  });
  const fileEditor = computed<Extract<Editor, { kind: "file" }> | null>((previous) => {
    const current = editor();
    return current.kind === "file" ? current : previous ?? null;
  });
  const failedName = () => {
    const current = editor();
    return current.kind === "failed" ? current.file.fileName : "";
  };

  const render = () => {
    if (kind() === "grid") return <><PluginsGrid {...props.gridProps} onAdd={openAdd} onDelete={target.set} />{dialogs()}</>;
    if (kind() === "failed") return <SettingsPageLayout title={failedName()} titleLeading={back()}>
      <Text testID={id("read-error")} role="alert">{t("filesView.error.readFileFailed")}</Text>
    </SettingsPageLayout>;
    if (kind() === "entry") {
      const entry = () => entryEditor()?.entry;
      const draft = () => entryEditor()?.draft;
      const spec = () => entry()?.spec ?? "";
      const valid = computed(() => optionsValid(draft()?.optionsJson ?? ""));
      return <>
        <SettingsPageLayout title={t("settings.plugins.page.header.entry")} titleLeading={back()} headerEnd={deleteButton()}
          titleAccessory={<Text class={`${badgeClass} font-medium text-muted-foreground`}>{entry()?.scope === "project" ? t("settings.plugins.sidebar.group.projectEntries") : t("settings.plugins.sidebar.group.userEntries")}</Text>}>
          <SettingsSection>
            <View class="flex-col gap-3">
              <PluginStatusBanner {...props.statusProps} target={configEntryRuntimeTarget(spec(), entry()?.sourcePath)} name={spec()} />
              {blocked(entryEditor()?.blockedByConfig)}
              <RegistryBanner {...props.registryProps} entryId={entry()?.id ?? ""} registryKey={entryEditor()?.registryKey ?? ""} />
            </View>
          </SettingsSection>
          <SettingsSection title={t("settings.plugins.page.field.spec")} settingsItem="plugins.spec">
            <Input testID={id("spec")} value={draft()?.spec ?? ""} onChange={(value) => change("spec", value)} onBlur={save}
              label={t("settings.plugins.page.field.spec")} placeholder={t("settings.plugins.page.field.spec.placeholder")} inputClass={`font-mono ${META}`} />
          </SettingsSection>
          <SettingsSection title={t("settings.plugins.page.field.options")} settingsItem="plugins.options">
            <View style={{ direction: "ltr" }} onFocusOut={save}>
              <Textarea testID={id("options")} value={draft()?.optionsJson ?? ""} onChange={(value) => change("optionsJson", value)}
                accessibilityLabel={t("settings.plugins.page.field.options")} placeholder="{ }" hasError={!valid()}
                class={`font-mono ${META} min-h-[200px]`} />
              {!valid() ? <Text testID={id("invalid")} class={`${MICRO} text-status-error`}>{t("settings.plugins.page.field.options.invalidJson")}</Text> : null}
            </View>
          </SettingsSection>
        </SettingsPageLayout>
        {dialogs()}
      </>;
    }
    if (kind() === "file") {
      const file = () => fileEditor()?.file;
      return <>
        <SettingsPageLayout title={t("settings.plugins.page.header.file")} titleLeading={back()} headerEnd={deleteButton()}
          titleAccessory={<View class="flex-row gap-2">
            <Text class={`${badgeClass} font-medium text-muted-foreground`}>{file()?.scope === "project" ? t("settings.plugins.sidebar.group.projectFiles") : t("settings.plugins.sidebar.group.userFiles")}</Text>
            <Text class={`${badgeClass} font-mono text-foreground`}>{file()?.fileName ?? ""}</Text>
          </View>}>
          <SettingsSection>
            <View class="flex-col gap-3">
              <PluginStatusBanner {...props.statusProps} target={pluginFileRuntimeTarget(file()?.absolutePath ?? "")} name={file()?.fileName ?? ""} />
              {blocked(fileEditor()?.blockedByConfig)}
            </View>
          </SettingsSection>
          <SettingsSection title={t("settings.plugins.page.field.content")} settingsItem="plugins.content">
            <View onFocusIn={() => { if (!release()) release.set(bindFileSave()); }} onFocusOut={() => {
              release()?.();
              release.set(null);
              save();
            }}>
              <Textarea testID={id("content")} value={fileEditor()?.draft.content ?? ""} onChange={(value) => change("content", value)}
                accessibilityLabel={t("settings.plugins.page.field.content")} disabled={fileEditor()?.loading}
                class={`font-mono ${META} min-h-[320px]`} />
            </View>
          </SettingsSection>
        </SettingsPageLayout>
        {dialogs()}
      </>;
    }
    return <View testID={id("loading")} class="h-full items-center justify-center">
      <Icon name="loader-4" class="mb-3 h-6 w-6 animate-spin opacity-50 text-muted-foreground" />
    </View>;
  };
  return () => render();
}
