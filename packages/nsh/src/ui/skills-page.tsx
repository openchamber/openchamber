import { cleanup, computed, effect, keymap, signal, Text, untracked, View, windowSize } from "nsh";
import { parse, stringify } from "yaml";
import { z } from "zod";

import { locationPartsFrom, locationValueFrom, mcpSkillServer, SKILL_LOCATION_OPTIONS } from "@/components/sections/skills/skillLocations";
import type { SkillLocationValue } from "@/components/sections/skills/skillLocations";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { getLanguageFromExtension } from "@/lib/toolHelpers";
import { getSkillSwitchState } from "@/stores/skillSwitch";
import { selectSkillPoliciesForDirectory, useSkillsStore } from "@/stores/useSkillsStore";
import type { DiscoveredSkill, PendingFile, SupportingFile } from "@/stores/useSkillsStore";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { ToolbarTooltipButton } from "./action-toolbar/action-toolbar";
import { Button } from "./button";
import { CodeMirrorEditor } from "./code-mirror-editor/code-mirror-editor";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { SimpleMarkdownRenderer } from "./markdown-renderer";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Select } from "./select";
import { SettingsInfoHint } from "./settings-info-hint";
import { SettingsPageLayout } from "./settings-page-layout";
import { SettingsFieldRow, SettingsSection, SettingsStackedField, SETTINGS_FIELD_LABEL_CLASS } from "./settings-section";
import { SkillUseField } from "./skill-use-field";
import { SkillsCatalogPage } from "./skills-catalog-page";
import { Textarea } from "./textarea";
import { toast } from "./toast";

type Store = ReturnType<typeof useSkillsStore.getState>;
type Draft = NonNullable<Store["skillDraft"]>;
type EditorLabels = Parameters<typeof CodeMirrorEditor>[0]["labels"];
type Document = { markdown: string; description: string; instructions: string; manual: boolean };
type FileEditor = { editingPath: string | null; path: string; initial: string; content: string; crlf: boolean; loading: boolean };

export type SkillsPageProps = {
  view?: "installed" | "catalog";
  settingsDirectory?: string | null;
  hasSettingsCheckout?: boolean;
  skills?: readonly DiscoveredSkill[];
  skillsLoaded?: boolean;
  selectedSkillName?: string | null;
  skillDraft?: Store["skillDraft"];
  setSelectedSkill?: Store["setSelectedSkill"];
  setSkillDraft?: Store["setSkillDraft"];
  getSkillDetail?: Store["getSkillDetail"];
  createSkill?: Store["createSkill"];
  updateSkill?: Store["updateSkill"];
  readSupportingFile?: Store["readSupportingFile"];
  writeSupportingFile?: Store["writeSupportingFile"];
  deleteSupportingFile?: Store["deleteSupportingFile"];
  editorSearchLabels?: EditorLabels;
  testID?: string;
};

const part = (id: string | undefined, suffix: string) => id ? `${id}-${suffix}` : undefined;
const editorClasses = { gutter: "border-r border-interactive-border bg-syntax-background", lineNumber: "text-muted-foreground" };
const editorStyles = { gutter: { paddingLeft: 0, paddingRight: 8 }, content: { paddingLeft: 6, paddingRight: 2, paddingVertical: 4 } };
const titleClass = "text-[13.5px] leading-[20px] text-muted-foreground";
const metaClass = "text-[12.5px] leading-[18px] text-muted-foreground";
const frontmatter = z.object({ description: z.string() });
const locationKey = {
  "project-opencode": "projectOpencode", "user-claude": "userClaude", "project-claude": "projectClaude",
  "user-agents": "userAgents", "project-agents": "projectAgents", "user-opencode": "userOpencode",
} as const;

const locationLabel = (value: SkillLocationValue) => t(`settings.skills.location.option.${locationKey[value]}.label`);
const locationDescription = (value: SkillLocationValue) => t(`settings.skills.location.option.${locationKey[value]}.description`);

function skillDocument(description: string, instructions: string, manual: boolean): Document {
  const header = stringify({ description }).trimEnd();
  const body = instructions.trimStart();
  return { description, instructions, manual, markdown: `---\n${header}\n---${body ? `\n\n${body}` : "\n"}` };
}

function parseDocument(markdown: string, manual: boolean): Document {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/);
  if (!match) return { markdown, description: "", instructions: markdown, manual };
  let description = "";
  try {
    const result = frontmatter.safeParse(parse(match[1]));
    if (result.success) description = result.data.description;
  } catch {
    description = "";
  }
  return { markdown, description, instructions: match[2].replace(/^\r?\n/, ""), manual };
}

const sameDocument = (left: Document, right: Document) => left.description === right.description
  && left.instructions === right.instructions && left.manual === right.manual;

function fileDocument(path: string | null, content: string): FileEditor {
  const text = content.replace(/\r\n?/g, "\n");
  const crlf = path !== null && content.includes("\r\n") && !/[\r\n]/.test(content.replaceAll("\r\n", ""));
  return { editingPath: path, path: path ?? "", initial: text, content: text, crlf, loading: false };
}

function defaultSearchLabels(): EditorLabels {
  return {
    find: t("filesView.editor.findInFile"), next: t("filesView.preview.find.nextAria"), previous: t("filesView.preview.find.previousAria"),
    replace: t("sidebarFilesTree.dialog.uploadConflicts.replace"), replaceAll: t("chat.permissionCard.replaceAll"),
    close: t("settings.common.actions.close"),
    caseSensitive: "", wholeWord: "", regex: "",
  };
}

function SkillsInstalledPage(props: SkillsPageProps) {
  const initialDocument = skillDocument("", "", false);
  const document = signal(initialDocument);
  const draftName = signal("");
  const draftLocation = signal<SkillLocationValue>("user-opencode");
  const preview = signal(false);
  const loading = signal(false);
  const creating = signal<string | null>(null);
  const pendingFiles = signal<PendingFile[]>([]);
  const supportingFiles = signal<SupportingFile[]>([]);
  const fileEditor = signal<FileEditor | null>(null);
  const deleteFile = signal<string | null>(null);
  const deleting = signal(false);
  const editorFontSize = select(useUIStore, (state) => state.editorFontSize);
  let alive = true;
  let currentKey: string | null = null;
  let initialized = false;
  let previousDraft: Draft | null = null;
  let saved = initialDocument;
  let fileRequest = 0;
  let writingFile = false;
  let saveRunning = false;
  const saves = new Map<string, () => Promise<void>>();
  cleanup(() => { alive = false; saves.clear(); });

  const directory = () => props.settingsDirectory ?? null;
  const policies = select(useSkillsStore, (state) => selectSkillPoliciesForDirectory(state, directory()));
  const editorHeight = () => {
    const vh = windowSize().height;
    const clamped = Math.min(680, Math.max(320, vh * 0.58));
    return Math.max(260, Math.min(clamped, vh - 220));
  };
  const selected = computed(() => props.skills?.find((skill) => skill.name === props.selectedSkillName) ?? null);
  const isNew = computed(() => Boolean(props.skillDraft && props.skillDraft.name === props.selectedSkillName && !selected()));
  const isReadOnly = () => selected()?.path === "<built-in>";
  const staleSelection = () => Boolean(props.skillsLoaded && props.selectedSkillName && !selected() && !props.skillDraft);
  const editorKey = computed(() => JSON.stringify([getRuntimeKey(), directory(), props.selectedSkillName, selected()?.path, isNew()]));
  const keyIsCurrent = (key: string) => alive && editorKey() === key;

  effect(() => {
    if (staleSelection()) props.setSelectedSkill?.(null);
  });

  const hydrate = (next: Document) => {
    const existing = document();
    const textDirty = initialized && existing.markdown !== saved.markdown;
    const manualDirty = initialized && existing.manual !== saved.manual;
    saved = next;
    initialized = true;
    document.set({ ...(textDirty ? existing : next), manual: manualDirty ? existing.manual : next.manual });
  };

  const dismissFile = () => {
    fileRequest += 1;
    fileEditor.set(null);
  };
  effect(() => {
    const key = editorKey();
    const draft = isNew() ? props.skillDraft ?? null : null;
    const name = props.selectedSkillName;
    const skill = selected();
    const read = props.getSkillDetail;
    const path = directory();
    if (currentKey !== key) {
      currentKey = key;
      initialized = false;
      previousDraft = null;
      untracked(() => {
        document.set(initialDocument);
        supportingFiles.set([]);
        deleteFile.set(null);
        dismissFile();
      });
    }
    if (draft) {
      if (previousDraft === draft) return;
      previousDraft = draft;
      untracked(() => {
        loading.set(false);
        draftName.set(draft.name);
        draftLocation.set(locationValueFrom(draft.scope, draft.source === "agents" ? "agents" : "opencode"));
        pendingFiles.set(draft.pendingFiles ?? []);
        hydrate(skillDocument(draft.description, draft.instructions ?? "", false));
      });
      return;
    }
    if (!skill || !name || !read) {
      loading.set(false);
      return;
    }
    let cancelled = false;
    loading.set(!initialized);
    void read(name, path).then((detail) => {
      if (cancelled || !keyIsCurrent(key) || !detail) return;
      const md = detail.sources.md;
      hydrate(skillDocument(md.description ?? "", md.instructions ?? "", md.disableModelInvocation === true));
      supportingFiles.set(md.supportingFiles);
    }, () => undefined).finally(() => {
      if (!cancelled && keyIsCurrent(key)) loading.set(false);
    });
    return () => { cancelled = true; };
  });

  const saveError = (reason: string) => toast.error(t("settings.common.status.saveFailedReason", { reason }));
  const drainSaves = async () => {
    if (saveRunning) return;
    saveRunning = true;
    try {
      for (const [key, save] of saves) {
        saves.delete(key);
        await save();
      }
    } finally {
      saveRunning = false;
    }
  };
  const requestSave = () => {
    const name = props.selectedSkillName?.trim();
    const write = props.updateSkill;
    if (isNew() || isReadOnly() || !name || !write || loading()) return;
    const key = editorKey();
    if (!initialized || currentKey !== key) return;
    const runtime = getRuntimeKey();
    const next = document();
    const path = directory();
    const targetPath = selected()?.path;
    const displayed = () => alive && keyIsCurrent(key) && !saves.has(key);
    saves.set(key, async () => {
      if (!alive || getRuntimeKey() !== runtime || (keyIsCurrent(key) && sameDocument(next, saved))) return;
      if (!next.description.trim()) {
        if (displayed()) saveError(t("settings.skills.page.toast.descriptionRequired"));
        return;
      }
      try {
        const ok = await write(name, {
          name, description: next.description.trim(), instructions: next.instructions.trim() || undefined,
          targetPath, disableModelInvocation: next.manual,
        }, path);
        if (getRuntimeKey() !== runtime) return;
        if (ok && keyIsCurrent(key)) saved = { ...next, markdown: skillDocument(next.description, next.instructions, next.manual).markdown };
        if (!ok && displayed()) saveError(t("settings.skills.page.toast.updateSkillFailed"));
      } catch (error) {
        if (displayed()) saveError(error instanceof Error ? error.message : String(error));
      }
    });
    void drainSaves();
  };

  const create = async () => {
    const key = editorKey();
    if (creating() === key) return;
    const name = draftName().trim().replace(/\s+/g, "-").toLowerCase();
    if (!name) { toast.error(t("settings.skills.page.toast.skillNameRequired")); return; }
    if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(name) || name.length > 64) { toast.error(t("settings.skills.page.toast.invalidSkillName")); return; }
    const current = document();
    if (!current.description.trim()) { toast.error(t("settings.skills.page.toast.descriptionRequired")); return; }
    if (props.skills?.some((entry) => entry.name === name)) { toast.error(t("settings.skills.page.toast.skillExists")); return; }
    const draft = props.skillDraft;
    const { scope, source } = locationPartsFrom(draftLocation());
    const files = pendingFiles();
    creating.set(key);
    try {
      const ok = await props.createSkill?.({
        name, description: current.description.trim(), instructions: current.instructions.trim() || undefined,
        scope, source, supportingFiles: files.length ? files : undefined, disableModelInvocation: current.manual,
      }, directory());
      if (!keyIsCurrent(key) || props.skillDraft !== draft) return;
      if (!ok) { toast.error(t("settings.skills.page.toast.createSkillFailed")); return; }
      props.setSkillDraft?.(null);
      pendingFiles.set([]);
      props.setSelectedSkill?.(name);
      toast.success(t("settings.skills.page.toast.skillCreated"));
    } catch {
      if (keyIsCurrent(key)) toast.error(t("settings.skills.page.toast.saveUnexpectedError"));
    } finally {
      if (creating() === key) creating.set(null);
    }
  };

  const reloadFiles = async (key: string, name: string, path: string | null) => {
    const detail = await props.getSkillDetail?.(name, path);
    if (keyIsCurrent(key) && detail) supportingFiles.set(detail.sources.md.supportingFiles);
  };
  const editFile = async (path: string) => {
    if (isNew()) {
      fileEditor.set(fileDocument(path, pendingFiles().find((entry) => entry.path === path)?.content ?? ""));
      return;
    }
    const name = props.selectedSkillName;
    const read = props.readSupportingFile;
    if (!name || !read) return;
    const key = editorKey();
    const ticket = ++fileRequest;
    fileEditor.set({ ...fileDocument(path, ""), loading: true });
    try {
      const contents = await read(name, path, directory());
      if (!keyIsCurrent(key) || ticket !== fileRequest) return;
      fileEditor.set(fileDocument(path, contents));
    } catch {
      if (!keyIsCurrent(key) || ticket !== fileRequest) return;
      toast.error(t("settings.skills.page.toast.loadFileContentFailed"));
      dismissFile();
    }
  };
  const fileChanged = (file: FileEditor) => !file.loading && (file.editingPath === null ? file.path.trim() !== "" : file.content !== file.initial);
  const saveFile = async () => {
    const file = fileEditor();
    if (!file || file.loading || writingFile || isReadOnly()) return;
    const path = file.path.trim();
    if (!path) { toast.error(t("settings.skills.page.toast.fileNameRequired")); return; }
    const edit = file.editingPath !== null;
    if (isNew()) {
      const files = pendingFiles();
      if (!edit && files.some((entry) => entry.path === path)) { toast.error(t("settings.skills.page.toast.fileExists")); return; }
      const next = { path, content: file.content };
      pendingFiles.set(edit ? files.map((entry) => entry.path === file.editingPath ? next : entry) : [...files, next]);
      toast.success(edit ? t("settings.skills.page.toast.fileUpdated", { path }) : t("settings.skills.page.toast.fileAdded", { path }));
      dismissFile();
      return;
    }
    const name = props.selectedSkillName;
    if (!name) { toast.error(t("settings.skills.page.toast.noSkillSelected")); return; }
    const key = editorKey();
    const root = directory();
    const content = file.crlf ? file.content.replaceAll("\n", "\r\n") : file.content;
    const ticket = fileRequest;
    const failure = () => toast.error(t(edit ? "settings.skills.page.toast.updateFileFailed" : "settings.skills.page.toast.createFileFailed"));
    writingFile = true;
    try {
      const savedFile = await props.writeSupportingFile?.(name, path, content, root);
      if (!keyIsCurrent(key)) return;
      if (!savedFile) { failure(); return; }
      toast.success(edit ? t("settings.skills.page.toast.fileUpdated", { path }) : t("settings.skills.page.toast.fileCreated", { path }));
      if (ticket === fileRequest) dismissFile();
      await reloadFiles(key, name, root).catch(() => undefined);
    } catch {
      if (keyIsCurrent(key)) failure();
    } finally {
      writingFile = false;
    }
  };
  const closeFile = () => {
    const file = fileEditor();
    if (file?.editingPath && fileChanged(file)) void saveFile();
    else dismissFile();
  };
  const queueDelete = (path: string) => {
    if (isReadOnly()) return;
    if (isNew()) {
      pendingFiles.set(pendingFiles().filter((entry) => entry.path !== path));
      toast.success(t("settings.skills.page.toast.fileRemoved", { path }));
    } else if (props.selectedSkillName) {
      deleteFile.set(path);
    }
  };
  const confirmDelete = async () => {
    const file = deleteFile();
    const name = props.selectedSkillName;
    if (!file || !name || deleting() || isReadOnly()) return;
    const root = directory();
    const key = editorKey();
    deleting.set(true);
    try {
      const deleted = await props.deleteSupportingFile?.(name, file, root);
      if (!keyIsCurrent(key)) return;
      if (!deleted) { toast.error(t("settings.skills.page.toast.deleteFileFailed")); return; }
      toast.success(t("settings.skills.page.toast.fileDeleted", { path: file }));
      deleteFile.set(null);
      await reloadFiles(key, name, root).catch(() => undefined);
    } catch {
      if (keyIsCurrent(key)) toast.error(t("settings.skills.page.toast.deleteFileFailed"));
    } finally {
      deleting.set(false);
    }
  };

  const labels = () => props.editorSearchLabels ?? defaultSearchLabels();
  const files = () => isNew() ? pendingFiles() : supportingFiles();
  const selectedLocation = () => {
    const skill = selected();
    return skill ? locationLabel(locationValueFrom(skill.scope, skill.source)) : "";
  };
  const locationIcons = (value: SkillLocationValue) => {
    const { scope, source } = locationPartsFrom(value);
    return (
      <>
        <Icon name={scope === "user" ? "user-3" : "folder"} class="size-3.5" />
        {source === "agents" ? <Icon name="robot-2" class="size-3.5" /> : null}
        <Text class="text-[13.5px]">{locationLabel(value)}</Text>
      </>
    );
  };
  const locationOptions = () => SKILL_LOCATION_OPTIONS.map(({ value, scope }) => ({
    value, title: locationLabel(value), disabled: scope === "project" && !(props.hasSettingsCheckout ?? Boolean(directory())),
  }));
  const locationSelect = (value: string) => {
    const option = SKILL_LOCATION_OPTIONS.find((entry) => entry.value === value);
    if (option) draftLocation.set(option.value);
  };
  const instructionsKey = signal(false);
  effect(() => {
    if (instructionsKey()) return keymap.bind("mod+enter", requestSave, { when: "always", forFocus: true, overFocused: true });
  });

  const nothingOpen = computed(() => (!props.selectedSkillName && !props.skillDraft) || staleSelection());
  const subtitle = () => {
    const service = mcpSkillServer(selected());
    if (service) return t("settings.skills.page.subtitle.mcpSkill", { server: service });
    return selected() ? t("settings.skills.page.subtitle.skillLocation", { location: selectedLocation() }) : t("settings.skills.page.subtitle.newSkill");
  };

  return () => {
    const empty = nothingOpen();
    if (empty || loading()) {
      return (
        <View testID={part(props.testID, empty ? "empty" : "loading")} class="h-full items-center justify-center px-4">
          {empty ? <Icon name="book-open" class="mb-3 size-10 opacity-50 sm:size-12" /> : null}
          <Text class={`text-center ${titleClass}`}>{t(empty ? "settings.skills.page.empty.title" : "settings.skills.page.loading.details")}</Text>
          {empty ? <Text class={`mt-1 text-center opacity-75 ${metaClass}`}>{t("settings.skills.page.empty.description")}</Text> : null}
        </View>
      );
    }
    return (
      <>
        <SettingsPageLayout title={isNew() ? t("settings.skills.page.title.newSkill") : props.selectedSkillName} description={subtitle()}>
          <SettingsSection testID={part(props.testID, "basic")} title={t("settings.skills.page.section.basicInformation")} settingsItem="skills.basic-information" contentClass="gap-0">
            {isNew() ? (
              <SettingsFieldRow label={t("settings.skills.page.field.skillNameLocation")} info={t("settings.skills.page.field.skillNameHint")}>
                <Input testID={part(props.testID, "name")} size="compact" class="w-40 px-2" value={draftName()}
                  onChange={(value) => draftName.set(value.toLowerCase().replace(/\s+/g, "-"))}
                  placeholder={t("settings.skills.page.field.skillNamePlaceholder")} />
                <Select testID={part(props.testID, "location")} label={t("settings.skills.page.field.skillNameLocation")} align="start" fitContent
                  options={locationOptions()} value={draftLocation()} onValueChange={locationSelect}
                  renderValue={() => <View class="flex-row items-center gap-1.5">{locationIcons(draftLocation())}</View>}
                  renderOption={(option) => {
                    const location = SKILL_LOCATION_OPTIONS.find(({ value }) => value === option.value);
                    if (!location) return null;
                    return <View class="gap-0.5">
                      <View class="flex-row items-center gap-2">{locationIcons(location.value)}</View>
                      <Text class="ms-6 text-[12px] leading-[17px] text-muted-foreground">{locationDescription(location.value)}</Text>
                    </View>;
                  }} />
              </SettingsFieldRow>
            ) : null}
            <SettingsStackedField label={<Text>{`${t("settings.common.field.description")} `}<Text class="text-status-error">*</Text></Text>}
              info={t("settings.skills.page.field.descriptionHint")} controlClass="w-full max-w-none">
              <View class="w-full" onFocusOut={requestSave}>
                <Textarea testID={part(props.testID, "description")} rows={2} value={document().description} disabled={isReadOnly()}
                  accessibilityLabel={t("settings.common.field.description")} placeholder={t("settings.skills.page.field.descriptionPlaceholder")}
                  class="w-full min-h-[60px] leading-[21px] bg-transparent" onChange={(value) => document.set(skillDocument(value, parseDocument(document().markdown, document().manual).instructions, document().manual))} />
              </View>
            </SettingsStackedField>
            <SkillUseField skill={isNew() ? null : selected()} directory={directory()} manual={document().manual} manualLocked={isReadOnly()}
              skillSwitchState={policies() && selected() ? getSkillSwitchState(policies() ?? [], selected()?.id ?? "") : undefined}
              setSkillEnabled={useSkillsStore.getState().setSkillEnabled}
              onManualChange={(manual: boolean) => { document.set({ ...document(), manual }); requestSave(); }} />
          </SettingsSection>
          <SettingsSection testID={part(props.testID, "instructions")} title={t("settings.skills.page.section.instructions")} settingsItem="skills.instructions"
            headerAction={<ToolbarTooltipButton id={part(props.testID, "preview") ?? "preview"} label={t("documentToolbar.preview")} icon="eye" pressed={preview()} onSelect={() => preview.set(!preview())} />}>
            <View class="w-full min-h-[260px] overflow-hidden rounded-md border border-surface-subtle bg-background" style={{ height: editorHeight() }}
              onFocusIn={() => instructionsKey.set(true)} onFocusOut={() => { instructionsKey.set(false); requestSave(); }}>
              {preview() ? (
                <ScrollableOverlay outerClass="h-full" contentClass="min-h-full px-4 py-3">
                  <SimpleMarkdownRenderer content={document().markdown} className="typography-markdown-body" frontmatter="hide" enableFileReferences={false} hostsDiagramPreview />
                </ScrollableOverlay>
              ) : (
                <CodeMirrorEditor testID={part(props.testID, "editor")} value={document().markdown} readOnly={isReadOnly()}
                  label={t("settings.skills.page.section.instructions")} labels={labels()} language="markdown" fontSize={editorFontSize()} softWrap
                  lineHeight={Math.round((editorFontSize() ?? 13) * 5 / 3)} lineNumberMinWidth={42} classes={editorClasses} styles={editorStyles}
                  class="h-full" enableSearch={props.editorSearchLabels !== undefined} onChange={(markdown) => document.set(parseDocument(markdown, document().manual))} />
              )}
            </View>
          </SettingsSection>
          <SettingsSection testID={part(props.testID, "files")} title={t("settings.skills.page.section.supportingFiles")} settingsItem="skills.supporting-files"
            headerAction={<Button testID={part(props.testID, "add-file")} disabled={isReadOnly()} size="xs" variant="outline" class="gap-1 font-normal" onPress={() => fileEditor.set(fileDocument(null, ""))}>
              <Icon name="add" class="size-3.5" /><Text>{t("settings.skills.page.actions.addFile")}</Text>
            </Button>}>
            {files().length === 0 ? <Text class={`py-1.5 ${metaClass}`}>{t("settings.skills.page.supportingFiles.empty")}</Text> : (
              <View class="flex-col">
                {files().map((file, index) => (
                  <View testID={part(props.testID, `file-${index}`)} role="button" accessibilityLabel={file.path} onPress={() => void editFile(file.path)} class={`group flex-row items-center gap-2 py-1.5 focus-visible:ring-2 focus-visible:ring-ring ${index ? "border-t border-surface-subtle" : ""}`}>
                    <Icon name="file" class="size-3.5 shrink-0 text-muted-foreground" />
                    <Text class="min-w-0 shrink truncate text-[13.5px] leading-[20px] text-foreground">{file.path}</Text>
                    {isNew() ? <Text class="shrink-0 rounded bg-status-warning/10 px-1.5 py-0.5 text-[12px] leading-[17px] text-status-warning">{t("settings.skills.page.badge.pending")}</Text> : null}
                    {!isReadOnly() ? <Button testID={part(props.testID, `delete-file-${index}`)} variant="ghost" size="sm" class="size-5 px-0 text-muted-foreground opacity-0 transition-opacity hover:text-status-error group-hover:opacity-100 focus-visible:opacity-100" accessibilityLabel={t("settings.common.actions.delete")} onPress={() => queueDelete(file.path)}>
                      <Icon name="delete-bin" class="size-3" />
                    </Button> : null}
                  </View>
                ))}
              </View>
            )}
          </SettingsSection>
          {isNew() ? (
            <SettingsSection>
              <View class="flex-row items-center gap-2">
                <Button testID={part(props.testID, "create")} disabled={creating() === editorKey() || !draftName().trim() || !document().description.trim()} size="xs" onPress={() => void create()} label={t(creating() === editorKey() ? "settings.common.actions.saving" : "settings.skills.page.actions.createSkill")} />
                <Button testID={part(props.testID, "cancel-create")} disabled={creating() === editorKey()} size="xs" variant="ghost" label={t("settings.common.actions.cancel")} onPress={() => { props.setSkillDraft?.(null); props.setSelectedSkill?.(null); }} />
              </View>
            </SettingsSection>
          ) : null}
        </SettingsPageLayout>

        <Dialog open={deleteFile() !== null} onOpenChange={(open) => { if (!open && !deleting()) deleteFile.set(null); }}>
          <DialogContent testID={part(props.testID, "delete-dialog")} class="max-w-md" closeOnEscape={!deleting()}>
            <DialogHeader>
              <DialogTitle>{t("settings.skills.page.deleteFileDialog.title")}</DialogTitle>
              <DialogDescription>{t("settings.skills.page.deleteFileDialog.description", { path: deleteFile() ?? "" })}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button testID={part(props.testID, "delete-cancel")} size="sm" variant="ghost" disabled={deleting()} onPress={() => deleteFile.set(null)} label={t("settings.common.actions.cancel")} />
              <Button testID={part(props.testID, "delete-confirm")} size="sm" variant="destructive" disabled={deleting()} onPress={() => void confirmDelete()} label={t("settings.common.actions.delete")} />
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={fileEditor() !== null} onOpenChange={(open) => { if (!open) closeFile(); }}>
          <DialogContent testID={part(props.testID, "file-dialog")} class="max-h-[85%] max-w-3xl">
            <DialogHeader class="shrink-0">
              <DialogTitle>{t(fileEditor()?.editingPath ? "settings.skills.page.fileDialog.titleEdit" : "settings.skills.page.fileDialog.titleAdd")}</DialogTitle>
              <DialogDescription>{t(fileEditor()?.editingPath ? "settings.skills.page.fileDialog.descriptionEdit" : "settings.skills.page.fileDialog.descriptionAdd")}</DialogDescription>
            </DialogHeader>
            {fileEditor()?.loading ? (
              <View class="flex-1 items-center justify-center py-8"><Text class={metaClass}>{t("settings.skills.page.loading.fileContent")}</Text></View>
            ) : (
              <View class="min-h-0 flex-1 gap-4 pt-2">
                <View class="shrink-0 gap-2">
                  <View class="flex-row items-center gap-1">
                    <Text class={SETTINGS_FIELD_LABEL_CLASS}>{t("settings.skills.page.fileDialog.field.filePath")}</Text>
                    {fileEditor()?.editingPath ? null : <SettingsInfoHint>{t("settings.skills.page.fileDialog.field.filePathHint")}</SettingsInfoHint>}
                  </View>
                  <Input testID={part(props.testID, "file-path")} value={fileEditor()?.path ?? ""} disabled={Boolean(fileEditor()?.editingPath)}
                    label={t("settings.skills.page.fileDialog.field.filePath")} placeholder={t("settings.skills.page.fileDialog.field.filePathPlaceholder")}
                    onChange={(path) => { const file = fileEditor(); if (file) fileEditor.set({ ...file, path }); }} />
                </View>
                <View class="min-h-0 flex-1 gap-2">
                  <Text class={SETTINGS_FIELD_LABEL_CLASS}>{t("settings.skills.page.fileDialog.field.content")}</Text>
                  <View class="min-h-[250px] overflow-hidden rounded-md border border-surface-subtle bg-background" style={{ height: windowSize().height * 0.45 }}>
                    <CodeMirrorEditor testID={part(props.testID, "file-editor")} labels={labels()} label={t("settings.skills.page.fileDialog.field.content")}
                      language={getLanguageFromExtension(fileEditor()?.path || "supporting-file.md") ?? undefined} fontSize={editorFontSize()}
                      lineHeight={Math.round((editorFontSize() ?? 13) * 5 / 3)} lineNumberMinWidth={42} classes={editorClasses} styles={editorStyles}
                      softWrap enableSearch={props.editorSearchLabels !== undefined} class="h-full" readOnly={isReadOnly()} value={fileEditor()?.content ?? ""}
                      onChange={(content) => { const file = fileEditor(); if (file) fileEditor.set({ ...file, content }); }} />
                  </View>
                </View>
              </View>
            )}
            <DialogFooter class="mt-4">
              {fileEditor()?.editingPath ? (
                <Button testID={part(props.testID, "file-close")} size="sm" disabled={fileEditor()?.loading} onPress={closeFile} label={t("settings.common.actions.close")} />
              ) : (
                <>
                  <Button testID={part(props.testID, "file-cancel")} size="sm" variant="ghost" onPress={dismissFile} label={t("settings.common.actions.cancel")} />
                  <Button testID={part(props.testID, "file-create")} size="sm" disabled={!fileEditor()?.path.trim()} onPress={() => void saveFile()} label={t("settings.skills.page.actions.createFile")} />
                </>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </>
    );
  };
}

export function SkillsPage(props: SkillsPageProps) {
  return () => props.view === "catalog" ? <SkillsCatalogPage mode="external" onModeChange={() => undefined} showModeTabs={false} /> : <SkillsInstalledPage {...props} />;
}
