import { effect, signal, Text, View } from "nsh";

import type { SkillsCatalogItem, SkillsInstallRequest, SkillsInstallResponse } from "@/lib/api/skills-catalog";
import type { ProjectEntry } from "@/lib/api/types";
import {
  SKILL_LOCATION_OPTIONS,
  locationPartsFrom,
  locationValueFrom,
  type SkillLocationValue,
} from "@/components/sections/skills/skillLocations";
import type { ConflictDecision, SkillConflict } from "@/components/sections/skills/catalog/InstallConflictsDialog";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { InstallConflictsDialog } from "./install-conflicts-dialog";
import { Select } from "./select";
import type { SelectOption } from "./select";
import { toast } from "./toast";

const LABEL = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

type InstallRequest = {
  source: string;
  subpath?: string;
  scope: "user" | "project";
  targetSource: "opencode" | "agents";
  skillDirs: string[];
  directoryOverride?: string | null;
  conflictDecisions?: Record<string, ConflictDecision>;
};

export type InstallSkillDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: SkillsCatalogItem[];
  installSkills?: (request: SkillsInstallRequest, options?: { directory?: string | null }) => Promise<SkillsInstallResponse>;
  loadSource?: (sourceId: string, options?: { refresh?: boolean }) => Promise<boolean>;
  isInstalling?: boolean;
  settingsDirectory?: { checkout: string | null };
  projects?: readonly ProjectEntry[];
  activeProjectId?: string | null;
  testID?: string;
};

const locationLabelText = (value: SkillLocationValue) => {
  switch (value) {
    case "project-opencode":
      return t("settings.skills.location.option.projectOpencode.label");
    case "user-agents":
      return t("settings.skills.location.option.userAgents.label");
    case "project-agents":
      return t("settings.skills.location.option.projectAgents.label");
    default:
      return t("settings.skills.location.option.userOpencode.label");
  }
};

const locationDescriptionText = (value: SkillLocationValue) => {
  switch (value) {
    case "project-opencode":
      return t("settings.skills.location.option.projectOpencode.description");
    case "user-agents":
      return t("settings.skills.location.option.userAgents.description");
    case "project-agents":
      return t("settings.skills.location.option.projectAgents.description");
    default:
      return t("settings.skills.location.option.userOpencode.description");
  }
};

const NO_PROJECTS: readonly ProjectEntry[] = [];

function LocationIcons(props: { scope: string; source: string }) {
  return (
    <>
      <Icon name={props.scope === "user" ? "user-3" : "folder"} class="size-4 shrink-0 text-muted-foreground" />
      {props.source === "agents" ? <Icon name="robot-2" class="size-4 shrink-0 text-muted-foreground" /> : null}
    </>
  );
}

export function InstallSkillDialog(props: InstallSkillDialogProps) {
  const scope = signal<"user" | "project">("user");
  const targetSource = signal<"opencode" | "agents">("opencode");
  const targetProjectId = signal<string | null>(null);
  const conflictsOpen = signal(false);
  const conflicts = signal<SkillConflict[]>([]);
  const baseRequest = signal<InstallRequest | null>(null);
  const projects = () => props.projects ?? NO_PROJECTS;
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);

  effect(() => {
    if (!props.open) return;
    scope.set("user");
    targetSource.set("opencode");
    targetProjectId.set(props.activeProjectId ?? null);
    conflictsOpen.set(false);
    conflicts.set([]);
    baseRequest.set(null);
  });

  const resolvedTargetProjectId = () => {
    const list = projects();
    if (list.length === 0) return null;
    const target = targetProjectId();
    if (target && list.some((project) => project.id === target)) return target;
    const active = props.activeProjectId;
    if (active && list.some((project) => project.id === active)) return active;
    return list[0]?.id ?? null;
  };
  const selectedTargetProject = () => projects().find((project) => project.id === resolvedTargetProjectId());

  const directoryOverride = () => {
    if (scope() !== "project") return null;
    if (props.settingsDirectory !== undefined) return props.settingsDirectory.checkout;
    const id = resolvedTargetProjectId();
    if (!id) return null;
    return projects().find((project) => project.id === id)?.path ?? null;
  };

  const doInstall = async (request: InstallRequest) => {
    const { items, installSkills, onOpenChange, loadSource } = props;
    if (!installSkills) return;
    const result = await installSkills({
      source: request.source,
      subpath: request.subpath,
      sourceId: items[0]?.sourceId,
      gitIdentityId: items[0]?.gitIdentityId,
      scope: request.scope,
      targetSource: request.targetSource,
      selections: request.skillDirs.map((skillDir) => ({ skillDir })),
      conflictPolicy: "prompt",
      conflictDecisions: request.conflictDecisions,
    }, { directory: request.directoryOverride ?? null });

    if (result.ok) {
      const skipped = result.skipped ?? [];
      if (skipped.length > 0) {
        toast.warning(t("settings.skills.catalog.installSkill.toast.skipped", {
          skills: skipped.map((entry) => `${entry.skillName} (${entry.reason})`).join(", "),
        }));
      } else {
        toast.success(t("settings.skills.catalog.installSkill.toast.installed"));
      }
      onOpenChange(false);
      await Promise.all([...new Set(items.map((item) => item.sourceId))].map((sourceId) => loadSource?.(sourceId, { refresh: true })));
      return;
    }

    if (result.error?.kind === "conflicts") {
      baseRequest.set({
        source: request.source,
        subpath: request.subpath,
        scope: request.scope,
        targetSource: request.targetSource,
        skillDirs: request.skillDirs,
        directoryOverride: request.directoryOverride ?? null,
      });
      conflicts.set(result.error.conflicts);
      conflictsOpen.set(true);
      return;
    }

    if (result.error?.kind === "authRequired") {
      toast.error(result.error.message || t("settings.skills.catalog.installSkill.toast.authRequired"));
      return;
    }

    toast.error(result.error?.message || t("settings.skills.catalog.installSkill.toast.installFailed"));
  };

  const location = () => locationValueFrom(scope(), targetSource());
  const locationOptions = (): SelectOption[] =>
    SKILL_LOCATION_OPTIONS.map(({ value }) => ({ value, title: `${locationLabelText(value)} ${locationDescriptionText(value)}` }));
  const projectOptions = (): SelectOption[] => projects().map((project) => ({ value: project.id, title: project.label || project.path }));
  const projectLabel = () => selectedTargetProject()?.label || selectedTargetProject()?.path
    || t("settings.skills.catalog.installSkill.field.chooseProjectPlaceholder");
  const warnings = () => props.items.flatMap((item) => item.warnings ?? []);
  const prefix = () => `${t("settings.skills.catalog.installSkill.descriptionPrefix")} `;
  const suffix = () => ` ${t("settings.skills.catalog.installSkill.descriptionSuffix")}`;
  const selectedCount = () => t("settings.skills.catalog.installFromRepo.selectedCount", { selected: props.items.length, total: props.items.length });

  const installDisabled = () =>
    props.isInstalling === true || props.items.some((item) => !item.installable) || (scope() === "project" && !directoryOverride());

  return () => {
    if (props.items.length === 0) return null;
    return (
      <>
        <Dialog open={props.open} onOpenChange={props.onOpenChange}>
          <DialogContent
            testID={props.testID}
            backdropTestID={part("backdrop")}
            class="max-w-md"
            showCloseButton={false}
            accessibilityDescription={props.items.length === 1 ? `${prefix()}${props.items[0].skillName}${suffix()}` : selectedCount()}
          >
            <DialogHeader>
              <DialogTitle testID={part("title")}>
                {props.items.length === 1 ? t("settings.skills.catalog.installSkill.title") : t("settings.skills.catalog.installFromRepo.title")}
              </DialogTitle>
              <Text testID={part("description")} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
                {props.items.length === 1
                  ? <>{prefix()}<Text class="font-semibold text-foreground">{props.items[0].skillName}</Text>{suffix()}</>
                  : selectedCount()}
              </Text>
            </DialogHeader>

            <View class="mt-2 flex-col gap-3">
              <View class="flex-row flex-wrap items-center gap-2">
                <Text class={`${LABEL} text-foreground`}>{t("settings.skills.catalog.installSkill.field.destination")}</Text>
                <Select
                  testID={part("destination")}
                  portalToBody
                  label={locationLabelText(location())}
                  options={locationOptions()}
                  value={location()}
                  align="start"
                  onValueChange={(value) => {
                    const selected = SKILL_LOCATION_OPTIONS.find((option) => option.value === value);
                    if (!selected) return;
                    const next = locationPartsFrom(selected.value);
                    scope.set(next.scope);
                    targetSource.set(next.source === "agents" ? "agents" : "opencode");
                  }}
                  renderValue={() => (
                    <View class="flex-row items-center gap-1.5">
                      <LocationIcons scope={scope()} source={targetSource()} />
                      <Text>{locationLabelText(location())}</Text>
                    </View>
                  )}
                  renderOption={(option) => {
                    const entry = SKILL_LOCATION_OPTIONS.find((candidate) => candidate.value === option.value);
                    return (
                      <View class="flex-col gap-0.5">
                        <View class="flex-row items-center gap-2">
                          <LocationIcons scope={entry?.scope ?? "user"} source={entry?.source ?? "opencode"} />
                          <Text>{entry ? locationLabelText(entry.value) : option.title}</Text>
                        </View>
                        {entry ? <Text class={`${MICRO} ms-5 text-muted-foreground`}>{locationDescriptionText(entry.value)}</Text> : null}
                      </View>
                    );
                  }}
                />
              </View>

              {scope() === "project" && props.settingsDirectory === undefined ? (
                <View testID={part("project-field")} class="flex-row flex-wrap items-center gap-2">
                  <Text class={`${LABEL} text-foreground`}>{t("settings.skills.catalog.installSkill.field.project")}</Text>
                  {projects().length === 0 ? (
                    <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("settings.skills.catalog.installSkill.field.noProjects")}</Text>
                  ) : (
                    <Select
                      testID={part("project")}
                      portalToBody
                      label={projectLabel()}
                      options={projectOptions()}
                      value={resolvedTargetProjectId() ?? ""}
                      placeholder={t("settings.skills.catalog.installSkill.field.chooseProjectPlaceholder")}
                      disabled={projects().length === 1}
                      align="start"
                      onValueChange={(value) => targetProjectId.set(value)}
                    />
                  )}
                </View>
              ) : null}

              {warnings().length ? (
                <View testID={part("warnings")} class="rounded bg-status-warning/10 px-2 py-1.5">
                  <Text class={`${MICRO} text-status-warning`}>{warnings().join(" · ")}</Text>
                </View>
              ) : null}
            </View>

            <DialogFooter>
              <Button testID={part("cancel")} size="sm" variant="ghost" onPress={() => props.onOpenChange(false)} label={t("settings.common.actions.cancel")} />
              <Button
                testID={part("install")}
                size="sm"
                disabled={installDisabled()}
                onPress={() => {
                  const first = props.items[0];
                  if (!first) return;
                  void doInstall({
                    source: first.repoSource,
                    subpath: first.repoSubpath,
                    scope: scope(),
                    targetSource: targetSource(),
                    skillDirs: props.items.map((item) => item.skillDir),
                    directoryOverride: directoryOverride(),
                  });
                }}
                label={props.isInstalling ? t("settings.skills.catalog.installSkill.actions.installing") : t("settings.skills.catalog.installSkill.actions.install")}
              />
            </DialogFooter>
            <View
              testID={part("close")}
              role="button"
              accessibilityLabel={t("dialog.common.actions.close")}
              onPress={() => props.onOpenChange(false)}
              class="absolute top-2.5 end-2.5 z-10 size-7 max-[1025px]:pointer-coarse:size-9 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
            >
              <Icon name="close" class="size-4" />
            </View>
          </DialogContent>
        </Dialog>

        <InstallConflictsDialog
          open={conflictsOpen()}
          onOpenChange={(open: boolean) => conflictsOpen.set(open)}
          conflicts={conflicts()}
          onConfirm={(decisions: Record<string, ConflictDecision>) => {
            const base = baseRequest();
            if (!base) return;
            void doInstall({ ...base, conflictDecisions: decisions, directoryOverride: base.directoryOverride ?? null });
            conflictsOpen.set(false);
          }}
        />
      </>
    );
  };
}
