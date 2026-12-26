import { effect, lifecycle, signal, Text, untracked, View, windowSize } from "nsh";
import { z } from "zod";
import type { I18nKey } from "@/lib/i18n";
import { loadDesktopSettings, updateDesktopSettings } from "@/lib/persistence";
import { captureRuntimeInstance } from "@/lib/runtime-switch";
import { resolveBehaviorPrompt } from "@/components/sections/behavior/behaviorPrompt";
import type { BehaviorPromptSource } from "@/components/sections/behavior/behaviorPrompt";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Select } from "./select";
import { SettingsPageLayout } from "./settings-page-layout";
import { SETTINGS_SELECT_ROW_TRIGGER_CLASS, SettingsCheckboxRow, SettingsFieldRow, SettingsSection } from "./settings-section";
import { Textarea } from "./textarea";
import { toast } from "./toast";

const agentsMdResponseSchema = z.object({
  content: z.string(),
  exists: z.boolean(),
  path: z.string().min(1).optional(),
});

export type BehaviorApiBody = {
  content?: string;
  exists?: boolean;
  path?: string;
  error?: string;
  success?: boolean;
};

export type BehaviorApiResponse = {
  ok: boolean;
  status: number;
  json: () => Promise<BehaviorApiBody>;
};

export type BehaviorAgentsMdRequest =
  | { method: "GET"; signal?: AbortSignal }
  | { method: "PUT"; body: string; signal?: AbortSignal };

export type BehaviorSettingsData = {
  responseStyleEnabled?: boolean;
  responseStylePreset?: string;
  responseStyleCustomInstructions?: string;
  globalBehaviorPrompt?: string;
};

export type BehaviorSettingsChanges = {
  globalBehaviorPrompt?: string;
  responseStyleEnabled: boolean;
  responseStylePreset: ResponseStyleValue;
  responseStyleCustomInstructions: string;
};

export type AutosaveResult = { ok: true; changed: boolean } | { ok: false; reason: string };
export type Autosave = { requestSave: () => void; onBlurCapture: () => void };

const AUTOSAVE_UNCHANGED: AutosaveResult = { ok: true, changed: false };
const AUTOSAVE_SAVED: AutosaveResult = { ok: true, changed: true };
const autosaveFailed = (reason: string): AutosaveResult => ({ ok: false, reason });

const RESPONSE_STYLE_OPTION_LABEL_KEYS = {
  concise: "settings.behavior.page.responseStyle.option.concise",
  detailed: "settings.behavior.page.responseStyle.option.detailed",
  mentor: "settings.behavior.page.responseStyle.option.mentor",
  pushback: "settings.behavior.page.responseStyle.option.pushback",
  noFiller: "settings.behavior.page.responseStyle.option.noFiller",
  matchEnergy: "settings.behavior.page.responseStyle.option.matchEnergy",
  warmPeer: "settings.behavior.page.responseStyle.option.warmPeer",
} as const satisfies Record<string, I18nKey>;

export type ResponseStylePreset = keyof typeof RESPONSE_STYLE_OPTION_LABEL_KEYS;
export type ResponseStyleValue = ResponseStylePreset | "custom";

const RESPONSE_STYLE_PRESETS: readonly ResponseStylePreset[] = ["concise", "detailed", "mentor", "pushback", "noFiller", "matchEnergy", "warmPeer"];

const RESPONSE_STYLE_VALUES: readonly ResponseStyleValue[] = [...RESPONSE_STYLE_PRESETS, "custom"];

const isResponseStylePreset = (value: string | undefined): value is ResponseStylePreset =>
  RESPONSE_STYLE_PRESETS.some((preset) => preset === value);

type BehaviorSettingsState = {
  prompt: string;
  responseStyleEnabled: boolean;
  responseStylePreset: ResponseStyleValue;
  responseStyleCustomInstructions: string;
};

const DEFAULT_BEHAVIOR_SETTINGS: BehaviorSettingsState = {
  prompt: "",
  responseStyleEnabled: false,
  responseStylePreset: "concise",
  responseStyleCustomInstructions: "",
};

const sanitizeResponseStylePreset = (value: string | undefined): ResponseStyleValue => {
  if (value === "custom") return "custom";
  return isResponseStylePreset(value) ? value : "concise";
};

const normalizeAgentsMdContent = (content: string) => (content.length > 0 && !content.endsWith("\n") ? `${content}\n` : content);

const readApiError = async (response: BehaviorApiResponse, fallback: string) => {
  const data = await response.json().catch(() => null);
  const error = data?.error;
  return error?.trim() ? error : fallback;
};

const unavailableAgentsMd = (): Promise<BehaviorApiResponse> => Promise.reject(new Error("AGENTS.md is unavailable."));

function serialAutosave(save: () => Promise<AutosaveResult>, isCurrent: () => boolean): Autosave {
  let running = false;
  let again = false;
  const drain = async () => {
    running = true;
    do {
      again = false;
      const result = await save().catch((error) => autosaveFailed(error instanceof Error ? error.message : String(error)));
      if (isCurrent() && !again && !result.ok) toast.error(t("settings.common.status.saveFailedReason", { reason: result.reason }));
    } while (again && isCurrent());
    running = false;
  };
  const requestSave = () => {
    if (running) again = true;
    else if (isCurrent()) void drain();
  };
  return { requestSave, onBlurCapture: requestSave };
}

export type BehaviorPageProps = {
  directory?: string | null;
  requestAgentsMd?: (request: BehaviorAgentsMdRequest) => Promise<BehaviorApiResponse>;
  loadResponseStyleSettings?: (signal: AbortSignal) => Promise<BehaviorSettingsData | null>;
  writeBehaviorSettings?: (changes: BehaviorSettingsChanges) => Promise<{ ok: boolean }>;
  presetInstructions?: (preset: ResponseStylePreset) => string;
  autosave?: (save: () => Promise<AutosaveResult>) => Autosave;
  watchAgentsMdFocus?: (refresh: () => void) => () => void;
  testID?: string;
};

export function BehaviorPage(props: BehaviorPageProps) {
  const prompt = signal("");
  const agentsMdPath = signal("AGENTS.md");
  const responseStyleEnabled = signal(DEFAULT_BEHAVIOR_SETTINGS.responseStyleEnabled);
  const responseStylePreset = signal<ResponseStyleValue>(DEFAULT_BEHAVIOR_SETTINGS.responseStylePreset);
  const responseStyleCustomInstructions = signal(DEFAULT_BEHAVIOR_SETTINGS.responseStyleCustomInstructions);
  const isLoading = signal(true);
  const failed = signal(false);
  const revision = signal(0);
  let saved: BehaviorSettingsState | null = null;
  let agentsMdOnDisk: string | null = null;
  let currentRuntime = captureRuntimeInstance();
  let scope = 0;

  const requestAgentsMd = (request: BehaviorAgentsMdRequest) => (props.requestAgentsMd ?? unavailableAgentsMd)(request);
  const loadSettings = (abortSignal: AbortSignal) =>
    props.loadResponseStyleSettings ? props.loadResponseStyleSettings(abortSignal) : loadDesktopSettings();
  const writeSettings = (changes: BehaviorSettingsChanges) =>
    props.writeBehaviorSettings ? props.writeBehaviorSettings(changes) : updateDesktopSettings(changes);
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  effect(() => {
    props.directory;
    revision();
    const loadScope = ++scope;
    const abort = new AbortController();
    const runtime = captureRuntimeInstance();
    currentRuntime = runtime;
    saved = null;
    agentsMdOnDisk = null;
    agentsMdPath.set("AGENTS.md");
    failed.set(false);
    isLoading.set(true);
    const load = async () => {
      try {
        const [data, agentsMdRes] = await Promise.all([
          loadSettings(abort.signal),
          requestAgentsMd({ method: "GET", signal: abort.signal }),
        ]);
        if (!agentsMdRes.ok || !data) throw new Error("Could not read behavior settings.");
        if (abort.signal.aborted || scope !== loadScope || !runtime()) return;
        let nextSettings: BehaviorSettingsState = {
          ...DEFAULT_BEHAVIOR_SETTINGS,
          responseStyleEnabled: data.responseStyleEnabled === true,
          responseStylePreset: sanitizeResponseStylePreset(data.responseStylePreset),
          responseStyleCustomInstructions: data.responseStyleCustomInstructions ?? "",
        };
        const settingsGlobalBehaviorPrompt = data.globalBehaviorPrompt;
        let promptSource: BehaviorPromptSource = { kind: "missing" };
        const agentsData = agentsMdResponseSchema.parse(await agentsMdRes.json());
        if (abort.signal.aborted || scope !== loadScope || !runtime()) return;
        agentsMdPath.set(agentsData.path ?? "AGENTS.md");
        agentsMdOnDisk = agentsData.exists ? agentsData.content : null;
        if (agentsData.exists) promptSource = { kind: "file", content: agentsData.content };
        nextSettings = { ...nextSettings, prompt: resolveBehaviorPrompt(promptSource, settingsGlobalBehaviorPrompt) };
        prompt.set(nextSettings.prompt);
        responseStyleEnabled.set(nextSettings.responseStyleEnabled);
        responseStylePreset.set(nextSettings.responseStylePreset);
        responseStyleCustomInstructions.set(nextSettings.responseStyleCustomInstructions);
        saved = nextSettings;
      } catch {
        if (!abort.signal.aborted) failed.set(true);
      } finally {
        if (!abort.signal.aborted) isLoading.set(false);
      }
    };
    void untracked(load);
    return () => {
      abort.abort();
      scope += 1;
      saved = null;
    };
  });

  effect(() => {
    const watchFocus = props.watchAgentsMdFocus;
    if (!watchFocus && lifecycle() !== "active") return;
    let abort: AbortController | null = null;
    const refresh = async () => {
      if (!saved || untracked(isLoading)) return;
      abort?.abort();
      const controller = new AbortController();
      abort = controller;
      const startScope = scope;
      const runtime = currentRuntime;
      try {
        const response = await requestAgentsMd({ method: "GET", signal: controller.signal });
        if (!response.ok) return;
        const data = agentsMdResponseSchema.parse(await response.json());
        const current = saved;
        if (controller.signal.aborted || scope !== startScope || !runtime() || !current || !data.exists) return;
        if (data.content === agentsMdOnDisk || untracked(prompt) !== current.prompt) return;
        agentsMdOnDisk = data.content;
        saved = { ...current, prompt: data.content };
        prompt.set(data.content);
      } catch {
        return;
      }
    };
    const refreshNow = () => { void untracked(refresh); };
    const release = watchFocus ? watchFocus(refreshNow) : undefined;
    if (!watchFocus) refreshNow();
    return () => { release?.(); abort?.abort(); };
  });

  const save = async (): Promise<AutosaveResult> => {
    const before = saved;
    if (!before || untracked(isLoading) || !currentRuntime()) return AUTOSAVE_UNCHANGED;
    const startScope = scope;
    const runtime = currentRuntime;
    const active = () => scope === startScope && runtime();
    const draft = untracked(prompt);
    const enabled = untracked(responseStyleEnabled);
    const preset = untracked(responseStylePreset);
    const custom = untracked(responseStyleCustomInstructions);
    const promptChanged = draft !== before.prompt;
    const settingsChanged =
      enabled !== before.responseStyleEnabled || preset !== before.responseStylePreset || custom !== before.responseStyleCustomInstructions;
    if (!promptChanged && !settingsChanged) return AUTOSAVE_UNCHANGED;

    const content = promptChanged ? normalizeAgentsMdContent(draft) : before.prompt;
    if (promptChanged) {
      const response = await requestAgentsMd({ method: "PUT", body: JSON.stringify({ content, expectedContent: agentsMdOnDisk }) });
      if (!runtime()) return AUTOSAVE_UNCHANGED;
      if (response.status === 409) return autosaveFailed(t("settings.behavior.page.toast.agentsMdChangedOnDisk"));
      if (!response.ok) return autosaveFailed(await readApiError(response, t("settings.behavior.page.toast.saveFailed")));
      if (active()) {
        agentsMdOnDisk = content;
        if (untracked(prompt) === draft) prompt.set(content);
      }
    }

    const changes: BehaviorSettingsChanges = {
      responseStyleEnabled: enabled,
      responseStylePreset: preset,
      responseStyleCustomInstructions: custom,
    };
    if (promptChanged) changes.globalBehaviorPrompt = content;
    if (!runtime()) return AUTOSAVE_UNCHANGED;
    const result = await writeSettings(changes);
    if (!active()) return AUTOSAVE_UNCHANGED;
    if (!result.ok) return autosaveFailed(t("settings.behavior.page.toast.saveFailed"));
    saved = { prompt: content, responseStyleEnabled: enabled, responseStylePreset: preset, responseStyleCustomInstructions: custom };
    return AUTOSAVE_SAVED;
  };

  const autosave = props.autosave?.(save) ?? serialAutosave(save, () => saved !== null && currentRuntime());

  const presetLabel = (value: ResponseStyleValue) =>
    value === "custom" ? t("settings.behavior.page.responseStyle.option.custom") : t(RESPONSE_STYLE_OPTION_LABEL_KEYS[value]);
  const responseStylePreview = () => {
    const preset = responseStylePreset();
    return preset === "custom" ? responseStyleCustomInstructions() : (props.presetInstructions?.(preset) ?? "");
  };

  return () =>
    failed() ? (
      <SettingsPageLayout title={t("settings.behavior.page.title")} namedBySidebar testID={props.testID}>
        <Text testID={part("status")} accessibilityLiveRegion="polite">
          {t("common.unavailable")}
        </Text>
        <Button testID={part("retry")} label={t("settings.webSearch.actions.retry")} onPress={() => revision.set(untracked(revision) + 1)} />
      </SettingsPageLayout>
    ) : (
      <SettingsPageLayout title={t("settings.behavior.page.title")} namedBySidebar testID={props.testID}>
        <SettingsSection
          title={t("settings.behavior.page.section.systemPrompt")}
          info={
            <View class="gap-1">
              <Text class="font-medium text-foreground">{t("settings.behavior.page.warning.title")}</Text>
              <Text>{t("settings.behavior.page.warning.description", { path: agentsMdPath() })}</Text>
            </View>
          }
          settingsItem="behavior.system-prompt"
          contentClass="space-y-3"
        >
          <Textarea
            onBlur={autosave.onBlurCapture}
            testID={part("prompt")}
            value={prompt()}
            onChange={(value) => prompt.set(value)}
            placeholder={t("settings.behavior.page.field.systemPromptPlaceholder")}
            accessibilityLabel={t("settings.behavior.page.section.systemPrompt")}
            disabled={isLoading()}
            outerClass={`h-[256px] max-[1025px]:pointer-coarse:h-[316px] min-h-[160px] max-h-[${windowSize().height * 0.7}px]`}
            class="w-full font-mono text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] bg-transparent"
          />
        </SettingsSection>

        <SettingsSection
          title={t("settings.behavior.page.section.responseStyle")}
          info={t("settings.behavior.page.responseStyle.tooltip")}
          settingsItem="behavior.response-style"
          contentClass="space-y-3"
        >
          <SettingsCheckboxRow
            testID={part("enabled")}
            checked={responseStyleEnabled()}
            onChange={(next: boolean) => {
              responseStyleEnabled.set(next);
              autosave.requestSave();
            }}
            disabled={isLoading()}
            label={t("settings.behavior.page.responseStyle.enable")}
            ariaLabel={t("settings.behavior.page.responseStyle.enableAria")}
          />
          <SettingsFieldRow label={t("settings.behavior.page.responseStyle.preset")} alignEnd={false}>
            <Select
              testID={part("preset")}
              label={t("settings.behavior.page.responseStyle.preset")}
              value={responseStylePreset()}
              options={RESPONSE_STYLE_VALUES.map((value) => ({ value, title: presetLabel(value) }))}
              onValueChange={(value) => {
                responseStylePreset.set(sanitizeResponseStylePreset(value));
                autosave.requestSave();
              }}
              disabled={isLoading() || !responseStyleEnabled()}
              triggerClass={SETTINGS_SELECT_ROW_TRIGGER_CLASS}
            />
          </SettingsFieldRow>
          <Textarea
            onBlur={autosave.onBlurCapture}
            testID={part("style")}
            value={responseStylePreview()}
            onChange={(value) => responseStyleCustomInstructions.set(value)}
            placeholder={t("settings.behavior.page.responseStyle.customPlaceholder")}
            accessibilityLabel={t("settings.behavior.page.section.responseStyle")}
            disabled={isLoading() || !responseStyleEnabled() || responseStylePreset() !== "custom"}
            outerClass="h-[130px] max-[1025px]:pointer-coarse:h-[155px] min-h-[120px]"
            class="w-full font-mono text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] bg-transparent"
          />
        </SettingsSection>
      </SettingsPageLayout>
    );
}
