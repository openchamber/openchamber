import { computed, effect, signal, Text, untracked, View } from "nsh";
import {
  addSetupCommand,
  canWriteShared,
  editSetupCommand,
  listSetupCommands,
  moveSetupCommand,
  removeSetupCommand,
} from "@/components/sections/projects/projectSetupModel";
import type { WorktreeCommandKind } from "@/components/sections/projects/projectSetupModel";
import type { ProjectSetupState } from "@/components/sections/projects/useProjectSetup";
import type { ProjectRef, ProjectSetup, ProjectSetupPatch } from "@/lib/openchamberConfig";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { projectFieldExit } from "./project-field-exit";
import { ProjectScopeChip, ProjectSetupUnavailable } from "./project-settings-bits";
import { SettingsCardPill } from "./settings-cards";
import { SettingsInfoHint } from "./settings-info-hint";
import { SETTINGS_HELPER_CLASS, SETTINGS_OPTION_STACK_CLASS, SettingsCheckboxRow, SettingsSection } from "./settings-section";
import { toast } from "./toast";

export type UpdateProjectSetup = (projectRef: ProjectRef, patch: ProjectSetupPatch) => Promise<boolean>;
export type SaveWorktreeSetupWait = (projectRef: ProjectRef, enabled: boolean) => Promise<boolean>;
export type CheckIsGitRepository = (path: string) => Promise<boolean>;

export type ProjectWorktreesTabProps = {
  projectRef: ProjectRef;
  setupState: ProjectSetupState;
  onOpenWorktrees?: () => void;
  checkIsGitRepository?: CheckIsGitRepository;
  updateProjectSetup?: UpdateProjectSetup;
  saveWorktreeSetupWaitEnabled?: SaveWorktreeSetupWait;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

const savedNowhere = () => Promise.resolve(false);

function CommandInput(props: {
  projectId: string;
  value: string;
  disabled?: boolean;
  autoFocus?: boolean;
  placeholder?: string;
  ariaLabel: string;
  onCommit: (text: string) => void;
  testID?: string;
}) {
  const draft = signal(untracked(() => props.value));
  const stored = computed(() => props.value);
  effect(() => {
    draft.set(stored());
  });
  const commit = () => {
    const text = untracked(draft);
    if (text.trim() !== props.value) props.onCommit(text);
  };
  const exit = projectFieldExit({ projectId: () => props.projectId, save: commit });
  return (
    <Input
      testID={props.testID}
      value={draft()}
      disabled={props.disabled}
      autoFocus={props.autoFocus}
      placeholder={props.placeholder}
      label={props.ariaLabel}
      onChange={(next) => {
        exit.enter();
        draft.set(next);
      }}
      onFocus={exit.enter}
      onBlur={exit.leave}
      submitBehavior="blurAndSubmit"
      onEscape={exit.escape}
      class="min-w-0 flex-1"
      inputClass="font-mono text-xs"
    />
  );
}

const COMMAND_TEXT = {
  setup: {
    aria: "settings.projects.worktrees.commandAria",
    placeholder: "settings.openchamber.worktrees.setup.commandPlaceholder",
    saveFailed: "settings.openchamber.worktrees.setup.toast.saveFailed",
  },
  teardown: {
    aria: "settings.projects.worktrees.teardownCommandAria",
    placeholder: "settings.openchamber.worktrees.teardown.commandPlaceholder",
    saveFailed: "settings.openchamber.worktrees.teardown.toast.saveFailed",
  },
} as const;

type SetupCommandsProps = {
  projectRef: ProjectRef;
  setup: ProjectSetup;
  setupState: ProjectSetupState;
  kind: WorktreeCommandKind;
  updateProjectSetup: UpdateProjectSetup;
  saveWorktreeSetupWaitEnabled: SaveWorktreeSetupWait;
  testID?: string;
};

function SetupCommands(props: SetupCommandsProps) {
  const adding = signal(false);
  const wait = signal(untracked(() => props.setup.setupWorktreeWait));
  const storedWait = computed(() => props.setup.setupWorktreeWait);
  effect(() => {
    wait.set(storedWait());
  });
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const text = () => COMMAND_TEXT[props.kind];
  const settle = async (ok: boolean) => {
    if (!ok) toast.error(t(text().saveFailed));
    await props.setupState.reload();
  };

  const write = () => props.setupState.write;
  const entries = () => listSetupCommands(props.setup, props.kind);
  const shareable = () => canWriteShared(props.setup);

  return (
    <View testID={props.testID} class="gap-4">
      <If when={entries().length > 0}>
        <View class="max-w-[40rem] gap-1.5" role="list">
          <Each of={entries()} key={(entry) => `${entry.source}:${entry.index}`}>{(entry, index) => {
            const editable = () => entry().source === "personal" || shareable();
            const position = () => index() + 1;
            const row = (name?: string) => part(name ? `command-${position()}-${name}` : `command-${position()}`);
            return (
              <View testID={row()} class={cx("flex-row items-center gap-2", entry().skipped && "opacity-60")}>
                <Text class={cx("w-4 shrink-0 text-end tabular-nums text-muted-foreground", META)}>{String(position())}</Text>
                <CommandInput
                  testID={row("input")}
                  projectId={props.projectRef.id}
                  value={entry().command}
                  disabled={!editable()}
                  ariaLabel={t(text().aria, { position: position() })}
                  onCommit={(command) => void editSetupCommand(props.setup, write(), entry(), command).then(settle)}
                />
                <If
                  when={entry().skipped}
                  else={
                    <ProjectScopeChip source={entry().source} />
                  }
                >
                  <SettingsCardPill tone="neutral">{t("settings.projects.worktrees.skipped")}</SettingsCardPill>
                </If>
                <DropdownMenu
                  align="end"
                  contentClass="w-fit min-w-40"
                  trigger={
                    <Button
                      testID={row("menu")}
                      variant="ghost"
                      size="icon"
                      class="h-7 w-7 shrink-0 text-muted-foreground"
                      accessibilityLabel={t("settings.projects.worktrees.commandMenuAria")}
                      disabled={!editable()}
                    >
                      <Icon name="more" class="size-4" />
                    </Button>
                  }
                >
                  <If when={shareable()}>
                    <DropdownMenuItem
                      testID={row("move")}
                      label={entry().source === "shared" ? t("settings.projects.shared.actions.makePersonal") : t("settings.projects.shared.actions.share")}
                      onSelect={() => void moveSetupCommand(props.setup, write(), entry()).then(settle)}
                    />
                  </If>
                  <DropdownMenuItem
                    testID={row("remove")}
                    variant="destructive"
                    label={entry().source === "shared" ? t("settings.projects.worktrees.removeForEveryone") : t("settings.openchamber.worktrees.setup.removeCommandAria")}
                    onSelect={() => void removeSetupCommand(props.setup, write(), entry()).then(settle)}
                  />
                </DropdownMenu>
              </View>
            );
          }}</Each>
        </View>
      </If>

      <If
        when={adding()}
        else={
          <Button testID={part("add")} variant="ghost" size="xs" class={cx("w-fit self-start font-normal", props.kind === "teardown" && "mb-0.5")} onPress={() => adding.set(true)}>
            <Icon name="add" class="size-4" />
            <Text>{t("settings.openchamber.worktrees.setup.addCommand")}</Text>
          </Button>
        }
      >
        <View class="max-w-[40rem] flex-row items-center gap-2 ps-6">
          <CommandInput
            testID={part("new-command")}
            projectId={props.projectRef.id}
            value=""
            autoFocus
            placeholder={t(text().placeholder)}
            ariaLabel={t("settings.openchamber.worktrees.setup.addCommand")}
            onCommit={(command) => {
              adding.set(false);
              if (command.trim()) void addSetupCommand(props.setup, write(), props.kind, command).then(settle);
            }}
          />
        </View>
      </If>

      <If when={props.kind === "setup"}>
        <View class={SETTINGS_OPTION_STACK_CLASS}>
          <If when={props.setup.shared.setupWorktree.length > 0}>
            <SettingsCheckboxRow
              testID={part("replace")}
              settingsItem="projects.worktree.setup.replace"
              checked={props.setup.personal.setupWorktreeMode === "replace"}
              onChange={(next: boolean) => void props.updateProjectSetup(props.projectRef, { setupWorktreeMode: next ? "replace" : "append" }).then(settle)}
              label={t("settings.projects.shared.replaceMode")}
            />
          </If>
          <SettingsCheckboxRow
            testID={part("wait")}
            settingsItem="projects.worktree.setup.wait"
            checked={wait()}
            onChange={(next: boolean) => {
              wait.set(next);
              void props.saveWorktreeSetupWaitEnabled(props.projectRef, next).then(settle);
            }}
            label={t("settings.openchamber.worktrees.setup.waitForCommands")}
          />
        </View>
      </If>
    </View>
  );
}

function CreateCommand(props: { projectRef: ProjectRef; setup: ProjectSetup; setupState: ProjectSetupState; updateProjectSetup: UpdateProjectSetup; testID?: string }) {
  return (
    <View testID={props.testID} class="gap-2">
      <View class="max-w-[40rem] flex-row items-center gap-2">
        <CommandInput
          testID={props.testID ? `${props.testID}-input` : undefined}
          projectId={props.projectRef.id}
          value={props.setup.personal.createWorktreeCommand}
          placeholder={t("settings.openchamber.worktrees.create.commandPlaceholder")}
          ariaLabel={t("settings.openchamber.worktrees.create.commandAria")}
          onCommit={(command) =>
            void props.updateProjectSetup(props.projectRef, { createWorktreeCommand: command.trim() }).then(async (ok) => {
              if (!ok) toast.error(t("settings.openchamber.worktrees.create.toast.saveFailed"));
              await props.setupState.reload();
            })
          }
        />
        <ProjectScopeChip source="personal" />
      </View>
      <View class="gap-0.5">
        <Text class={cx("font-medium text-foreground", META)}>{t("settings.openchamber.worktrees.create.emptyUsesGit")}</Text>
        <Text class={SETTINGS_HELPER_CLASS}>{t("settings.openchamber.worktrees.create.syntax")}</Text>
      </View>
    </View>
  );
}

function PathHint(props: { prefix: string; suffix: string }) {
  return (
    <SettingsInfoHint>
      <Text>
        {props.prefix}{" "}
        <Text class="rounded bg-sidebar-accent/50 px-1 font-mono text-xs">$ROOT_PROJECT_PATH</Text>{" "}
        {props.suffix}
      </Text>
    </SettingsInfoHint>
  );
}

export function ProjectWorktreesTab(props: ProjectWorktreesTabProps) {
  const isGitRepo = signal<boolean | null>(null);
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const updateSetup = (projectRef: ProjectRef, patch: ProjectSetupPatch) => (props.updateProjectSetup ?? savedNowhere)(projectRef, patch);
  const saveWait = (projectRef: ProjectRef, enabled: boolean) => (props.saveWorktreeSetupWaitEnabled ?? savedNowhere)(projectRef, enabled);

  effect(() => {
    const path = props.projectRef.path;
    const check = props.checkIsGitRepository;
    let cancelled = false;
    untracked(() => isGitRepo.set(null));
    if (check) {
      check(path).then(
        (result) => {
          if (!cancelled) isGitRepo.set(result);
        },
        () => undefined,
      );
    }
    return () => {
      cancelled = true;
    };
  });

  const ready = () => (props.setupState.load.state === "ready" ? props.setupState.load.setup : null);

  return (
    <>
      <If
        when={isGitRepo() === false}
        else={
          <View testID={props.testID}>
            <If when={ready()}>{(current) => (
              <SettingsSection
                testID={part("create")}
                title={t("settings.openchamber.worktrees.create.title")}
                settingsItem="projects.worktree.create"
                info={t("settings.openchamber.worktrees.create.info")}
              >
                <CreateCommand testID={part("create-command")} projectRef={props.projectRef} setup={current()} setupState={props.setupState} updateProjectSetup={updateSetup} />
              </SettingsSection>
            )}</If>

            <SettingsSection
              testID={part("setup")}
              title={t("settings.openchamber.worktrees.setup.title")}
              settingsItem="projects.worktree"
              titleAccessory={<PathHint prefix={t("settings.openchamber.worktrees.setup.tooltipPrefix")} suffix={t("settings.openchamber.worktrees.setup.tooltipSuffix")} />}
            >
              <If when={ready()} else={<ProjectSetupUnavailable setupState={props.setupState} />}>{(current) => (
                <SetupCommands
                  testID={part("setup-commands")}
                  projectRef={props.projectRef}
                  setup={current()}
                  setupState={props.setupState}
                  kind="setup"
                  updateProjectSetup={updateSetup}
                  saveWorktreeSetupWaitEnabled={saveWait}
                />
              )}</If>
            </SettingsSection>

            <If when={ready()}>{(current) => (
              <SettingsSection
                testID={part("teardown")}
                title={t("settings.openchamber.worktrees.teardown.title")}
                settingsItem="projects.worktree.teardown"
                titleAccessory={<PathHint prefix={t("settings.openchamber.worktrees.teardown.tooltipPrefix")} suffix={t("settings.openchamber.worktrees.teardown.tooltipSuffix")} />}
              >
                <SetupCommands
                  testID={part("teardown-commands")}
                  projectRef={props.projectRef}
                  setup={current()}
                  setupState={props.setupState}
                  kind="teardown"
                  updateProjectSetup={updateSetup}
                  saveWorktreeSetupWaitEnabled={saveWait}
                />
              </SettingsSection>
            )}</If>

            <If when={props.onOpenWorktrees}>
              <SettingsSection testID={part("manage")} title={t("settings.projects.worktrees.manageTitle")}>
                <View class="flex-row flex-wrap items-center gap-3">
                  <Text class={SETTINGS_HELPER_CLASS}>{t("settings.projects.worktrees.manageDescription")}</Text>
                  <Button testID={part("manage-open")} variant="outline" size="sm" onPress={() => props.onOpenWorktrees?.()}>
                    <Text>{t("sessions.sidebar.project.actions.manageWorktrees")}</Text>
                    <Icon name="arrow-right-s" class="h-4 w-4" />
                  </Button>
                </View>
              </SettingsSection>
            </If>
          </View>
        }
      >
        <View testID={props.testID}>
          <SettingsSection testID={part("setup")} title={t("settings.openchamber.worktrees.setup.title")} settingsItem="projects.worktree">
            <Text class={SETTINGS_HELPER_CLASS}>{t("settings.openchamber.worktrees.state.gitOnly")}</Text>
          </SettingsSection>
        </View>
      </If>
    </>
  );
}
