import { computed, signal, Text, View, effect } from "nsh";

import { isPrimaryMode } from "@/components/chat/mobileControlsUtils";
import type { useProjectIdentityForm } from "@/components/sections/projects/useProjectIdentityForm";
import type { ProjectSetupState as ReactProjectSetupState } from "@/components/sections/projects/useProjectSetup";
import type { ProjectSetup, ProjectSetupPatch } from "@/lib/openchamberConfig";
import { useProjectIdentity } from "@/hooks/useProjectIdentity";
import { parseModelIdentifier } from "@/lib/modelIdentifier";
import { selectIsModelMissingFromCatalog, useConfigStore } from "@/stores/useConfigStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { Button } from "./button";
import { AgentSelector } from "./commands-agent-selector";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { ModelSelector } from "./model-selector";
import { projectFieldExit } from "./project-field-exit";
import { ProjectRepositorySection } from "./project-repository-section";
import { ProjectSetupUnavailable } from "./project-settings-bits";
import { SETTINGS_HELPER_CLASS, SettingsCheckboxRow, SettingsFieldRow, SettingsSection } from "./settings-section";
import { toast } from "./toast";

type ProjectIdentityForm = ReturnType<typeof useProjectIdentityForm>;

export type ProjectRef = { id: string; path: string };

export type ProjectGeneralForm = Pick<
  ProjectIdentityForm,
  "project" | "parsedDefaultModel" | "defaultVariant" | "defaultAgent" | "setDefaultAgent" | "handleDefaultModelChange" | "handleDefaultVariantChange"
>;

export type ProjectGeneralSetupState = Pick<ReactProjectSetupState, "load" | "reload">;

export type ProjectSetupWrites = {
  updateProjectSetup?: (projectRef: ProjectRef, patch: ProjectSetupPatch) => Promise<boolean>;
  updateSharedProjectSetup?: (projectRef: ProjectRef, patch: { plansDir: string | null }) => Promise<boolean>;
  ensureSharedSetupTrusted?: (projectRef: ProjectRef, setup: ProjectSetup) => Promise<void>;
  resetSharedSetupTrust?: (projectRef: ProjectRef) => Promise<boolean>;
};

export type ProjectGeneralTabProps = ProjectSetupWrites & {
  form: ProjectGeneralForm;
  projectRef: ProjectRef;
  setupState: ProjectGeneralSetupState;
  vscodeRuntime?: boolean;
  testID?: string;
};

const part = (testID: string | undefined, suffix: string) => (testID ? `${testID}-${suffix}` : undefined);

function ChatDefaultsSection(props: { form: ProjectGeneralForm; testID?: string }) {
  const modelUnavailableNote = select(useConfigStore, (state) => {
    const directory = props.form.project?.path;
    const { providerId, modelId } = props.form.parsedDefaultModel;
    if (!selectIsModelMissingFromCatalog(state, directory, providerId, modelId)) return null;
    const global = parseModelIdentifier(state.settingsDefaultModel);
    const globalRuns = global !== null && !selectIsModelMissingFromCatalog(state, directory, global.providerId, global.modelId);
    return globalRuns ? "usesGlobal" : "unavailable";
  });

  return (
    <If when={props.form.project}>{(project) => (
      <SettingsSection
        testID={part(props.testID, "chat-defaults")}
        title={t("settings.projects.page.section.chatDefaults")}
        info={t("settings.projects.page.section.chatDefaultsDescription")}
        contentClass="space-y-0"
      >
        <SettingsFieldRow settingsItem="projects.default-agent" label={t("settings.projects.page.field.projectAgent")}>
          <AgentSelector
            directory={project().path}
            agentName={props.form.defaultAgent || ""}
            onChange={(agentName: string) => props.form.setDefaultAgent(agentName || undefined)}
            filter={(agent: { mode?: string }) => isPrimaryMode(agent.mode)}
          />
        </SettingsFieldRow>
        <SettingsFieldRow
          settingsItem="projects.default-model"
          label={t("settings.projects.page.field.projectModel")}
          description={
            modelUnavailableNote() ? (
              <Text testID={part(props.testID, "model-note")} class="text-status-warning">
                {modelUnavailableNote() === "usesGlobal"
                  ? t("settings.projects.page.field.projectModelUnavailableUsesGlobal")
                  : t("settings.projects.page.field.projectModelUnavailable")}
              </Text>
            ) : undefined
          }
        >
          <ModelSelector
            directory={project().path}
            providerId={props.form.parsedDefaultModel.providerId}
            modelId={props.form.parsedDefaultModel.modelId}
            onChange={props.form.handleDefaultModelChange}
            variant={props.form.defaultVariant}
            onVariantChange={props.form.handleDefaultVariantChange}
          />
        </SettingsFieldRow>
      </SettingsSection>
    )}</If>
  );
}

function TeamFileSection(props: { projectRef: ProjectRef; setupState: ProjectGeneralSetupState; writes: ProjectSetupWrites; testID?: string }) {
  const setup = () => (props.setupState.load.state === "ready" ? props.setupState.load.setup : null);
  const storedPlansDir = computed(() => setup()?.shared.plansDir ?? "");
  const plansDirDraft = signal(storedPlansDir());
  const busy = signal(false);
  effect(() => {
    plansDirDraft.set(storedPlansDir());
  });

  const savePlansDir = async () => {
    const next = plansDirDraft().trim();
    if (next === storedPlansDir()) return;
    busy.set(true);
    try {
      const saved = props.writes.updateSharedProjectSetup ? await props.writes.updateSharedProjectSetup(props.projectRef, { plansDir: next || null }) : false;
      if (!saved) {
        toast.error(t("settings.projects.shared.toast.shareFailed"));
        plansDirDraft.set(storedPlansDir());
        return;
      }
      await props.setupState.reload();
    } finally {
      busy.set(false);
    }
  };

  const exit = projectFieldExit({ projectId: () => props.projectRef.id, save: () => void savePlansDir() });

  const reviewTrust = async () => {
    const current = setup();
    if (!current) return;
    busy.set(true);
    try {
      await props.writes.ensureSharedSetupTrusted?.(props.projectRef, current);
      await props.setupState.reload();
    } finally {
      busy.set(false);
    }
  };

  const forgetTrust = async () => {
    busy.set(true);
    try {
      const reset = props.writes.resetSharedSetupTrust ? await props.writes.resetSharedSetupTrust(props.projectRef) : false;
      if (!reset) toast.error(t("settings.projects.shared.toast.shareFailed"));
      await props.setupState.reload();
    } finally {
      busy.set(false);
    }
  };

  return (
    <SettingsSection
      testID={part(props.testID, "team")}
      title={t("settings.projects.team.title")}
      settingsItem="projects.shared"
      contentClass="space-y-5"
    >
      <If when={setup()} else={<ProjectSetupUnavailable testID={part(props.testID, "team-description")} setupState={props.setupState} />}>{(current) => (
        <>
          <Text
            testID={part(props.testID, "team-description")}
            class={`max-w-[40rem] ${current().shared.status === "invalid" ? "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-warning" : SETTINGS_HELPER_CLASS}`}
          >
            {current().shared.status === "invalid"
              ? t("settings.projects.shared.invalid", { path: current().shared.path, reason: current().shared.reason ?? "" })
              : current().shared.status === "ok"
                ? t("settings.projects.team.description.ok", { path: current().shared.path })
                : t("settings.projects.team.description.missing", { path: current().shared.path })}
          </Text>

          <If when={current().trust.hash !== null}>
            <View
              testID={part(props.testID, "trust")}
              class={`flex max-w-[40rem] items-center gap-3 rounded-lg p-3 ${current().trust.trusted ? "bg-oc-tile" : "bg-status-warning/10"}`}
            >
              <If
                when={current().trust.trusted}
                else={
                  <Icon name="error-warning" class="size-4 shrink-0 text-status-warning" />
                }
              >
                <Icon name="shield-check" class="size-4 shrink-0 text-status-success" />
              </If>
              <Text class="min-w-0 flex-1 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">
                {current().trust.trusted ? t("settings.projects.team.trust.allowed") : t("settings.projects.team.trust.waiting")}
              </Text>
              <If
                when={current().trust.trusted}
                else={
                  <Button
                    testID={part(props.testID, "trust-review")}
                    size="xs"
                    variant="outline"
                    class="shrink-0"
                    disabled={busy()}
                    onPress={() => void reviewTrust()}
                    label={t("settings.projects.team.trust.review")}
                  />
                }
              >
                <Button
                  testID={part(props.testID, "trust-revoke")}
                  size="xs"
                  variant="ghost"
                  class="shrink-0 font-normal"
                  disabled={busy()}
                  onPress={() => void forgetTrust()}
                  label={t("settings.projects.team.trust.revoke")}
                />
              </If>
            </View>
          </If>

          <SettingsFieldRow
            label={t("settings.projects.shared.plansDir")}
            info={t("settings.projects.shared.plansDirInfo")}
            settingsItem="projects.shared.plansDir"
          >
            <Input
              testID={part(props.testID, "plans-dir")}
              value={plansDirDraft()}
              onChange={(value) => {
                exit.enter();
                plansDirDraft.set(value);
              }}
              onFocus={exit.enter}
              onBlur={exit.leave}
              onEscape={exit.escape}
              submitBehavior="blurAndSubmit"
              placeholder={t("settings.projects.shared.plansDirPlaceholder")}
              label={t("settings.projects.shared.plansDirAria")}
              disabled={busy() || current().shared.status === "invalid"}
              class="@xl:w-[11.0625rem]"
              inputClass="font-mono text-xs"
            />
          </SettingsFieldRow>
        </>
      )}</If>
    </SettingsSection>
  );
}

function NotesTodosSection(props: { projectRef: ProjectRef; setupState: ProjectGeneralSetupState; writes: ProjectSetupWrites; testID?: string }) {
  const busy = signal(false);

  const toggle = async (next: boolean) => {
    busy.set(true);
    try {
      const saved = props.writes.updateProjectSetup ? await props.writes.updateProjectSetup(props.projectRef, { notesTodosInRepository: next }) : false;
      if (!saved) toast.error(t("settings.projects.notesTodos.toast.saveFailed"));
      await props.setupState.reload();
    } finally {
      busy.set(false);
    }
  };

  return (
    <If when={props.setupState.load.state === "ready" ? props.setupState.load.setup : null}>{(setup) => (
      <SettingsSection testID={part(props.testID, "notes-todos")} title={t("settings.projects.notesTodos.title")}>
        <SettingsCheckboxRow
          testID={part(props.testID, "notes-todos-repository")}
          settingsItem="projects.notes-todos.repository"
          checked={setup().personal.notesTodosInRepository}
          busy={busy()}
          onChange={(next: boolean) => void toggle(next)}
          label={t("settings.projects.notesTodos.inRepository")}
          description={t("settings.projects.notesTodos.inRepositoryDescription")}
        />
      </SettingsSection>
    )}</If>
  );
}

function RepositorySection(props: { projectRef: ProjectRef }) {
  const identity = useHook(() => useProjectIdentity(props.projectRef.path));
  return <ProjectRepositorySection projectRef={props.projectRef} load={identity().load} />;
}

export function ProjectGeneralTab(props: ProjectGeneralTabProps) {
  const writes: ProjectSetupWrites = {
    updateProjectSetup: (ref, patch) => props.updateProjectSetup?.(ref, patch) ?? Promise.resolve(false),
    updateSharedProjectSetup: (ref, patch) => props.updateSharedProjectSetup?.(ref, patch) ?? Promise.resolve(false),
    ensureSharedSetupTrusted: (ref, setup) => props.ensureSharedSetupTrusted?.(ref, setup) ?? Promise.resolve(),
    resetSharedSetupTrust: (ref) => props.resetSharedSetupTrust?.(ref) ?? Promise.resolve(false),
  };
  return (
    <>
      <ChatDefaultsSection form={props.form} testID={props.testID} />
      {props.vscodeRuntime ? null : <RepositorySection projectRef={props.projectRef} />}
      {props.vscodeRuntime ? null : (
        <NotesTodosSection projectRef={props.projectRef} setupState={props.setupState} writes={writes} testID={props.testID} />
      )}
      <TeamFileSection projectRef={props.projectRef} setupState={props.setupState} writes={writes} testID={props.testID} />
    </>
  );
}
