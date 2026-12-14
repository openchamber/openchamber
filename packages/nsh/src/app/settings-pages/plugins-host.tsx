import { cleanup, computed, effect, signal, untracked } from "nsh";
import { z } from "zod";

import { configEntryRuntimeTarget, findRuntimeMatches, pluginFileRuntimeTarget, resolveLoadState, resolveUpdateFlag } from "@/components/sections/plugins/pluginLoadState";
import type { PluginRuntimeTarget } from "@/components/sections/plugins/pluginLoadState";
import { useIntegrationPolicyState } from "@/components/sections/shared/useIntegrationPolicyBlock";
import { reportSettingsSaveState } from "@/lib/persistence";
import { getRuntimeKey } from "@/lib/runtime-switch";
import {
  createPluginsStore,
  getPluginRegistryKey,
  getPluginsConfigDirectory,
  getPluginsScopeKey,
  getPluginUpdateKey,
  usePluginsStore,
} from "@/stores/usePluginsStore";
import type { PluginDraft, PluginEntry, PluginFile } from "@/stores/usePluginsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { t } from "../../lib/i18n";
import { select, track } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { PluginsPage } from "../../ui/plugins-page";
import type { PluginsPageProps } from "../../ui/plugins-page";
import { toast } from "../../ui/toast";
import { hasSettingsCheckout } from "./settings-directory";
import { settingsTargetHost } from "./settings-target";

type PluginsStore = typeof usePluginsStore;
type PluginPageScope = { store: PluginsStore; directory: () => string | null };
type Editor = NonNullable<PluginsPageProps["editor"]>;
type SaveResult = { ok: true } | { ok: false; reason: string };

const openAddListeners = new Set<() => void>();

export function openPluginAdd(): void {
  for (const open of openAddListeners) open();
}

type PluginOptions = NonNullable<PluginEntry["options"]>;
type OptionsParse = { ok: true; value?: PluginOptions } | { ok: false };

const pluginOptions = z.custom<PluginOptions>(
  (parsed) => parsed !== null && parsed !== undefined && Object.getPrototypeOf(parsed) === Object.prototype,
);

function parseOptionsJson(raw: string): OptionsParse {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return { ok: true };
  try {
    const parsed = pluginOptions.safeParse(JSON.parse(trimmed));
    return parsed.success ? { ok: true, value: parsed.data } : { ok: false };
  } catch {
    return { ok: false };
  }
}

const stringifyOptions = (options: PluginOptions | undefined): string =>
  !options || Object.keys(options).length === 0 ? "" : JSON.stringify(options, null, 2);

function optionsEqual(left: string, right: string): boolean {
  if (left.trim() === right.trim()) return true;
  const parsedLeft = parseOptionsJson(left);
  const parsedRight = parseOptionsJson(right);
  return parsedLeft.ok && parsedRight.ok && stringifyOptions(parsedLeft.value) === stringifyOptions(parsedRight.value);
}

const buildEntryDraft = (entry: PluginEntry): PluginDraft => ({
  mode: "entry", scope: entry.scope, spec: entry.spec, optionsJson: stringifyOptions(entry.options), fileName: "", content: "",
});

const buildFileDraft = (file: PluginFile, content: string): PluginDraft => ({
  mode: "file", scope: file.scope, spec: "", optionsJson: "", fileName: file.fileName, content,
});

export function pluginPage() {
  const target = settingsTargetHost("opencode");
  const activeProjectId = select(useProjectsStore, (state) => state.activeProjectId);
  const page = computed((): PluginPageScope => {
    const destination = target.scopedDirectory();
    if (!destination) return { store: usePluginsStore, directory: getPluginsConfigDirectory };
    return untracked(() => ({ store: createPluginsStore(destination, true), directory: destination }));
  });
  const configDirectory = computed(() => {
    activeProjectId();
    getRuntimeKey();
    return page().directory();
  });
  effect(() => {
    const { store } = page();
    configDirectory();
    untracked(() => void store.getState().loadPlugins());
  });
  return { page, configDirectory, projectSelector: target.projectSelector, target: target.target, vscode: target.vscode };
}

export function PluginsPageHost(props: { testID?: string }) {
  const { page, configDirectory, projectSelector, target, vscode } = pluginPage();
  const state = computed(() => track(page().store));
  const policyRevision = computed(() => state().policyRevision);
  const policy = useHook(() => useIntegrationPolicyState(configDirectory(), policyRevision()));
  const catalogIsCurrent = computed(() => state().loadedDirectory === configDirectory() && state().loadedRuntimeKey === getRuntimeKey());
  const selectedEntry = computed(() => {
    const { selectedId, entries } = state();
    return selectedId ? entries.find((entry) => entry.id === selectedId) ?? null : null;
  });
  const selectedFile = computed(() => {
    const { selectedId, files } = state();
    return selectedId ? files.find((file) => file.id === selectedId) ?? null : null;
  });
  const loadingFile = signal(false);
  const failedFileKey = signal<string | null>(null);
  const originalFileContent = new Map<string, string>();
  let hydrated: { id: string; directory: string | null; value: PluginDraft } | null = null;
  const selectedId = computed(() => state().selectedId);
  const fileKey = computed(() => JSON.stringify([configDirectory(), selectedId()]));

  cleanup(() => page().store.getState().setSelected(null));

  effect(() => {
    const store = page().store;
    const directory = configDirectory();
    const entry = selectedEntry();
    const file = selectedFile();
    const current = catalogIsCurrent();
    const key = fileKey();
    let cancelled = false;
    untracked(() => {
      const setDraft = (draft: PluginDraft | null) => {
        if (draft !== null || store.getState().draft !== null) store.getState().setDraft(draft);
      };
      if (!current) {
        hydrated = null;
        setDraft(null);
        return;
      }
      const hydrate = (id: string, value: PluginDraft) => {
        if (store.getState().selectedId !== id || page().directory() !== directory) return;
        const previous = hydrated;
        const draft = store.getState().draft;
        const dirty = previous?.id === id && previous.directory === directory && draft !== null && (
          draft.spec !== previous.value.spec
          || !optionsEqual(draft.optionsJson, previous.value.optionsJson)
          || draft.content !== previous.value.content
        );
        hydrated = { id, directory, value };
        if (!dirty) setDraft(value);
      };
      if (entry) {
        hydrate(entry.id, buildEntryDraft(entry));
        return;
      }
      if (file) {
        loadingFile.set(hydrated?.id !== file.id || hydrated.directory !== directory);
        void store.getState().readFile(file.id).then((result) => {
          if (cancelled || page().directory() !== directory) return;
          loadingFile.set(false);
          if (!result) {
            originalFileContent.delete(key);
            hydrated = null;
            failedFileKey.set(key);
            setDraft(null);
            return;
          }
          failedFileKey.set(null);
          originalFileContent.set(key, result.content);
          hydrate(file.id, buildFileDraft(file, result.content));
        });
        return;
      }
      hydrated = null;
      setDraft(null);
    });
    return () => { cancelled = true; };
  });

  const save = async (): Promise<SaveResult | null> => {
    const store = page().store;
    const { draft } = store.getState();
    const directory = configDirectory();
    if (!draft || !catalogIsCurrent() || page().directory() !== directory) return null;
    const entry = selectedEntry();
    const file = selectedFile();
    if (entry && draft.mode === "entry") {
      const spec = draft.spec.trim();
      if (spec === entry.spec && optionsEqual(draft.optionsJson, stringifyOptions(entry.options))) return null;
      if (!spec) return { ok: false, reason: t("settings.plugins.validation.specRequired") };
      const options = parseOptionsJson(draft.optionsJson);
      if (!options.ok) return { ok: false, reason: t("settings.plugins.page.field.options.invalidJson") };
      const result = await store.getState().updateEntry(entry.id, { spec, options: options.value });
      if (result.invalidSpec) return { ok: false, reason: t("settings.plugins.validation.specUnloadable") };
      if (!result.ok) return { ok: false, reason: result.message || t("settings.plugins.toast.reloadFailed") };
      if (result.reloadFailed) return { ok: false, reason: result.warning || result.message || t("settings.plugins.toast.reloadFailed") };
      return { ok: true };
    }
    if (file && draft.mode === "file") {
      if (hydrated?.id !== file.id || hydrated.directory !== directory) return null;
      const key = fileKey();
      const original = originalFileContent.get(key);
      if (original === undefined || draft.content === original) return null;
      const result = await store.getState().updateFile(file.id, { content: draft.content });
      if (!result.ok) return { ok: false, reason: result.message || t("settings.plugins.toast.reloadFailed") };
      originalFileContent.set(key, draft.content);
      if (result.reloadFailed) return { ok: false, reason: result.warning || result.message || t("settings.plugins.toast.reloadFailed") };
      return { ok: true };
    }
    return null;
  };

  let saving: Promise<void> | null = null;
  let again = false;
  let mounted = true;
  cleanup(() => { mounted = false; });
  const requestSave = () => {
    if (saving) {
      again = true;
      return;
    }
    saving = (async () => {
      do {
        again = false;
        let result: SaveResult | null;
        try {
          result = await save();
        } catch (error) {
          result = { ok: false, reason: error instanceof Error ? error.message : String(error) };
        }
        if (!mounted) return;
        if (result) reportSettingsSaveState(result.ok ? "saved" : "error");
        if (result && !result.ok && !again) toast.error(t("settings.common.status.saveFailedReason", { reason: result.reason }));
      } while (again && mounted);
    })().finally(() => { saving = null; });
  };

  const runtimeScope = computed(() => getPluginsScopeKey(configDirectory()));
  const runtimeStatus = (target: PluginRuntimeTarget | null) => {
    const runtime = state().runtime;
    if (runtime.kind === "idle" || runtime.scope !== runtimeScope()) return { kind: "loading" as const };
    if (runtime.kind === "failed" || !target) return { kind: "unknown" as const };
    const matched = findRuntimeMatches(target, runtime.plugins);
    return { kind: "known" as const, load: resolveLoadState(matched), update: resolveUpdateFlag(matched) };
  };
  const packageUpdate = (target: PluginRuntimeTarget | null) =>
    target?.kind === "package" ? state().packageUpdates[getPluginUpdateKey(runtimeScope(), target.target)] ?? null : null;

  const editor = computed((): Editor => {
    const current = state();
    if (!current.selectedId) return { kind: "grid" };
    const entry = selectedEntry();
    const file = selectedFile();
    const draft = current.draft;
    const ready = policy().status === "ready";
    if (entry && draft?.mode === "entry") {
      const blockedByConfig = entry.policyResource
        ? ready && entry.switchState !== "off" && policy().isBlockedByRule(entry.policyResource)
        : false;
      return { kind: "entry", entry, draft, registryKey: getPluginRegistryKey(entry), blockedByConfig };
    }
    if (file && failedFileKey() === fileKey()) return { kind: "failed", file };
    if (file && draft?.mode === "file" && hydrated?.id === file.id && hydrated.directory === configDirectory()) {
      const blockedByConfig = file.policyResource
        ? ready && file.switchState !== "off" && policy().isBlockedByRule(file.policyResource)
        : false;
      return { kind: "file", file, draft, loading: loadingFile(), blockedByConfig };
    }
    return { kind: "loading" };
  });

  const statusTarget = computed(() => {
    const current = editor();
    if (current.kind === "entry") return configEntryRuntimeTarget(current.entry.spec, current.entry.sourcePath);
    if (current.kind === "file") return pluginFileRuntimeTarget(current.file.absolutePath);
    return null;
  });

  const deletePlugin: NonNullable<PluginsPageProps["deletePlugin"]> = async (item) => {
    const store = page().store.getState();
    return item.kind === "entry" ? store.deleteEntry(item.id) : store.deleteFile(item.id);
  };

  const subscribeOpenAdd = (open: () => void) => {
    openAddListeners.add(open);
    return () => { openAddListeners.delete(open); };
  };

  return (
    <PluginsPage
      testID={props.testID}
      editor={editor()}
      onSelect={(id) => page().store.getState().setSelected(id)}
      setDraft={(draft) => page().store.getState().setDraft(draft)}
      requestSave={requestSave}
      deletePlugin={deletePlugin}
      notify={(tone, message) => (tone === "success" ? toast.success(message) : toast.error(message))}
      subscribeOpenAdd={subscribeOpenAdd}
      gridProps={{
        projectSelector: projectSelector(),
        data: {
          entries: state().entries,
          files: state().files,
          setSelected: (id) => page().store.getState().setSelected(id),
          loadPlugins: (options) => page().store.getState().loadPlugins(options),
          loadRegistryInfo: (options) => page().store.getState().loadRegistryInfo(options),
          checkUpdates: () => page().store.getState().checkUpdates(),
          isLoadingRegistry: state().isLoadingRegistry,
          isCheckingUpdates: state().isCheckingUpdates,
          runtime: state().runtime,
          runtimeScope: runtimeScope(),
          registryFor: (entry) => state().registryInfo[getPluginRegistryKey(entry)],
          packageIsUpdating: (target) => state().packageUpdates[getPluginUpdateKey(runtimeScope(), target)]?.kind === "running",
          updateToLatest: (id) => page().store.getState().updateToLatest(id),
          updatePackage: (target) => page().store.getState().updatePackage(target),
          setEntryEnabled: (id, enabled) => page().store.getState().setEntryEnabled(id, enabled),
          setFileEnabled: (id, enabled) => page().store.getState().setFileEnabled(id, enabled),
          bumpPolicyRevision: () => page().store.getState().bumpPolicyRevision(),
          policy: policy(),
        },
      }}
      addProps={{
        hasProjectScope: vscode || hasSettingsCheckout(target().routeDirectory),
        createEntry: (input) => page().store.getState().createEntry(input),
        createFile: (input) => page().store.getState().createFile(input),
      }}
      statusProps={{
        runtimeStatus: runtimeStatus(statusTarget()),
        packageUpdate: packageUpdate(statusTarget()),
        loadRuntime: () => page().store.getState().loadRuntime(),
        updatePackage: (target) => page().store.getState().updatePackage(target),
      }}
      registryProps={{
        registryInfo: state().registryInfo,
        updateToLatest: (id) => page().store.getState().updateToLatest(id),
      }}
    />
  );
}
