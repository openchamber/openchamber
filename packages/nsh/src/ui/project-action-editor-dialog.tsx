import { effect, signal, Text, untracked, View } from "nsh";

import type { OpenChamberProjectAction, ProjectSetupSource } from "@/lib/openchamberConfig";
import { buildProjectActionDesktopForwardOptions, PROJECT_ACTION_ICONS } from "@/lib/projectActions";
import { PROJECT_ACTION_PLATFORMS as PLATFORMS, projectActionIconName } from "@/components/sections/projects/projectSetupModel";
import type { ProjectActionPlatform as Platform } from "@/components/sections/projects/projectSetupModel";

import { touchType } from "../host/touch-type";
import { Button } from "./button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { DropdownMenu } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { icons } from "./icons";
import type { IconName } from "./icons";
import { Input } from "./input/input";
import { Select } from "./select";
import { SettingsCheckboxRow, SettingsChipGroup, SettingsStackedField, SETTINGS_HELPER_CLASS } from "./settings-section";
import { Textarea } from "./textarea";
import { t, template } from "../lib/i18n";

export type DesktopSshInstances = Parameters<typeof buildProjectActionDesktopForwardOptions>[0];

export type ProjectActionEditorTarget = {
  action: OpenChamberProjectAction | null;
  source: ProjectSetupSource;
};

export type ProjectActionEditorDialogProps = {
  target: ProjectActionEditorTarget | null;
  canShare: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (action: OpenChamberProjectAction, to: ProjectSetupSource) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
  isMobile?: boolean;
  isDesktopShellApp?: boolean;
  desktopSshInstances?: DesktopSshInstances;
  onLoadDesktopSsh?: () => Promise<void>;
  testID?: string;
};

const NO_SSH_FORWARD = "__none__";

const isIconName = (name: string): name is IconName => Object.hasOwn(icons, name);

const iconOf = (name: string): IconName => (isIconName(name) ? name : "play");

const createActionId = (): string => crypto.randomUUID();

export function ProjectActionEditorDialog(props: ProjectActionEditorDialogProps) {
  const draft = signal<OpenChamberProjectAction>({ id: "", name: "", command: "" });
  const source = signal<ProjectSetupSource>("personal");
  const busy = signal(false);
  const partID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  effect(() => {
    const target = props.target;
    if (!target) return;
    untracked(() => {
      draft.set(target.action ?? { id: createActionId(), name: "", command: "", icon: "play" });
      source.set(target.source);
    });
  });

  effect(() => {
    if (!props.isDesktopShellApp || !props.target) return;
    void untracked(() => props.onLoadDesktopSsh?.())?.catch(() => undefined);
  });

  const desktopForwardOptions = () => (props.isDesktopShellApp ? buildProjectActionDesktopForwardOptions(props.desktopSshInstances ?? []) : []);

  const update = (patch: Partial<OpenChamberProjectAction>) => draft.set({ ...untracked(draft), ...patch });
  const platforms = () => draft().platforms ?? [];
  const openUrl = () => draft().autoOpenUrl === true;
  const togglePlatform = (platform: Platform) => {
    const current = untracked(platforms);
    const next = current.includes(platform) ? current.filter((entry) => entry !== platform) : [...current, platform];
    update({ platforms: next.length > 0 && next.length < PLATFORMS.length ? next : undefined });
  };

  const canSave = () =>
    draft().name.trim().length > 0 && draft().command.trim().length > 0 && !busy() && (source() === "personal" || props.canShare);
  const isNew = () => props.target?.action === null;

  const run = async (operation: () => Promise<boolean>) => {
    busy.set(true);
    try {
      if (await operation()) props.onOpenChange(false);
    } finally {
      busy.set(false);
    }
  };

  const save = () => {
    const current = untracked(draft);
    return run(() =>
      props.onSave(
        {
          ...current,
          name: current.name.trim(),
          command: current.command.trim(),
          openUrl: current.autoOpenUrl ? current.openUrl?.trim() || undefined : undefined,
          desktopOpenSshForward: current.autoOpenUrl ? current.desktopOpenSshForward : undefined,
        },
        untracked(source),
      ),
    );
  };

  const sourceHint = () =>
    !props.canShare && source() === "shared"
      ? t("settings.projects.actionEditor.savedIn.teamUnavailable")
      : source() === "shared"
        ? t("settings.projects.actionEditor.savedIn.teamHint")
        : t("settings.projects.actionEditor.savedIn.personalHint");

  const iconPicker = () => (
    <DropdownMenu
      testID={partID("icon-menu")}
      align="start"
      contentClass="w-[18.75rem] p-2"
      trigger={
        <Button
          testID={partID("icon")}
          variant="outline"
          size="icon"
          class="shrink-0"
          accessibilityLabel={t("settings.projects.actions.field.selectIconAria")}
        >
          <Icon name={iconOf(projectActionIconName(draft().icon))} class="h-4 w-4" />
        </Button>
      }
    >
      <View class="flex-row flex-wrap gap-1">
        {PROJECT_ACTION_ICONS.map((entry) => {
          const selected = () => (draft().icon || "play") === entry.key;
          return (
            <View
              testID={partID(`icon-${entry.key}`)}
              role="button"
              accessibilityLabel={t("settings.projects.actions.field.iconAria", { icon: entry.label })}
              accessibilityState={{ pressed: selected() }}
              onPress={() => update({ icon: entry.key })}
              class={`h-8 w-8 items-center justify-center rounded-md text-foreground hover:bg-interactive-hover ${selected() ? "bg-interactive-selection text-interactive-selection-foreground" : ""}`}
            >
              <Icon name={iconOf(entry.Icon)} class="h-4 w-4" />
            </View>
          );
        })}
      </View>
    </DropdownMenu>
  );

  const sshForward = () => {
    const options = desktopForwardOptions();
    const value = draft().desktopOpenSshForward && options.some((entry) => entry.id === draft().desktopOpenSshForward)
      ? (draft().desktopOpenSshForward ?? NO_SSH_FORWARD)
      : NO_SSH_FORWARD;
    const manual = t("settings.projects.actions.field.useOutputManualUrl");
    return (
      <Select
        testID={partID("ssh-forward")}
        label={t("settings.projects.actions.field.desktopSshForward")}
        value={value}
        disabled={!openUrl() || options.length === 0}
        triggerClass="w-full"
        options={[{ value: NO_SSH_FORWARD, title: manual }, ...options.map((entry) => ({ value: entry.id, title: entry.label }))]}
        renderValue={(option) => (
          <Text>{options.length === 0 ? t("settings.projects.actions.state.noDesktopSshForwards") : option?.title ?? manual}</Text>
        )}
        onValueChange={(next) => update({ desktopOpenSshForward: next === NO_SSH_FORWARD ? undefined : next })}
      />
    );
  };

  return (
    <Dialog open={props.target !== null} onOpenChange={props.onOpenChange}>
      <DialogContent testID={props.testID} class="max-w-3xl">
        <DialogHeader>
          <DialogTitle testID={partID("title")}>
            {isNew() ? t("settings.projects.actionEditor.titleNew") : t("settings.projects.actionEditor.titleEdit")}
          </DialogTitle>
        </DialogHeader>

        <View testID={partID("body")} class={props.isMobile ? "flex-col gap-5" : "flex-row gap-x-10"}>
          <View class="min-w-0 flex-1 flex-col gap-5">
            <View class="flex-row items-center gap-2">
              {iconPicker()}
              <Input
                testID={partID("name")}
                value={draft().name}
                autoFocus={isNew()}
                onChange={(value) => update({ name: value })}
                placeholder={t("settings.projects.actions.field.actionNamePlaceholder")}
                label={t("settings.projects.actions.field.actionNamePlaceholder")}
                class="min-w-0 flex-1"
              />
            </View>
            <SettingsStackedField label={t("settings.projects.actions.field.command")} controlClass="max-w-none">
              <View class="w-full" style={{ direction: "ltr" }}>
                <Textarea
                  testID={partID("command")}
                  value={draft().command}
                  onChange={(value) => update({ command: value })}
                  placeholder={t("settings.projects.actions.field.commandPlaceholder")}
                  accessibilityLabel={t("settings.projects.actions.field.command")}
                  fieldMinHeight={touchType() ? 52 : 132}
                  class="font-mono text-xs leading-[16px] max-[1025px]:pointer-coarse:leading-[21.333px]"
                />
              </View>
            </SettingsStackedField>
            <SettingsStackedField
              label={t("settings.projects.actionEditor.savedIn")}
              descriptionPlacement="after"
              description={
                <View testID={partID("source-hint")} class="min-h-[2.25rem]">
                  <Text>{sourceHint()}</Text>
                </View>
              }
            >
              <SettingsChipGroup
                testID={partID("source")}
                value={source()}
                onChange={(value: ProjectSetupSource) => source.set(value)}
                accessibilityLabel={t("settings.projects.actionEditor.savedIn")}
                options={[
                  { value: "shared", label: t("settings.projects.scope.team"), disabled: !props.canShare && source() !== "shared" },
                  { value: "personal", label: t("settings.projects.scope.personal") },
                ]}
              />
            </SettingsStackedField>
          </View>
          <View class="min-w-0 flex-1 flex-col gap-5">
            <View class="flex-col gap-5">
              <SettingsStackedField label={t("settings.projects.actions.runIn.label")} info={t("settings.projects.actions.runIn.info")}>
                <SettingsChipGroup
                  testID={partID("run-in")}
                  value={draft().runIn === "parent" ? "parent" : "worktree"}
                  onChange={(value: "worktree" | "parent") => update({ runIn: value === "parent" ? "parent" : undefined })}
                  accessibilityLabel={t("settings.projects.actions.runIn.aria")}
                  options={[
                    { value: "worktree", label: t("settings.projects.actions.runIn.worktree") },
                    { value: "parent", label: t("settings.projects.actions.runIn.project") },
                  ]}
                />
              </SettingsStackedField>

              <SettingsStackedField label={t("settings.projects.actionEditor.platforms")}>
                <View
                  testID={partID("platforms")}
                  role="group"
                  accessibilityLabel={t("settings.projects.actionEditor.platforms")}
                  class="flex-row flex-wrap items-center gap-1"
                >
                  <Button
                    testID={partID("platform-all")}
                    variant="chip"
                    size="xs"
                    class="font-normal"
                    pressed={platforms().length === 0}
                    onPress={() => update({ platforms: undefined })}
                  >
                    <Text>{t("settings.projects.actionEditor.platformsAll")}</Text>
                  </Button>
                  {PLATFORMS.map((platform) => (
                    <Button
                      testID={partID(`platform-${platform.value}`)}
                      variant="chip"
                      size="xs"
                      class="font-normal"
                      pressed={platforms().includes(platform.value)}
                      onPress={() => togglePlatform(platform.value)}
                    >
                      <Text>{platform.label}</Text>
                    </Button>
                  ))}
                </View>
              </SettingsStackedField>
            </View>
            <View class="gap-2">
              <SettingsCheckboxRow
                testID={partID("open-url")}
                checked={draft().autoOpenUrl === true}
                onChange={(checked: boolean) => update({ autoOpenUrl: checked ? true : undefined })}
                label={t("settings.projects.actionEditor.openUrl")}
                info={t("settings.projects.actions.field.overrideUrlTooltip")}
              />
              <View class="gap-2 ps-6">
                <Input
                  testID={partID("url")}
                  value={draft().openUrl ?? ""}
                  disabled={!openUrl()}
                  onChange={(value) => update({ openUrl: value })}
                  placeholder={t("settings.projects.actions.field.overrideUrlPlaceholder")}
                  label={t("settings.projects.actions.field.overrideUrlPlaceholder")}
                  class="w-full"
                  inputClass="font-mono text-xs"
                />
                <Text testID={partID("url-variables")} class={`${SETTINGS_HELPER_CLASS} ${openUrl() ? "" : "opacity-60"}`}>
                  {template("settings.projects.actions.field.overrideUrlVariables")}
                </Text>
                <If when={props.isDesktopShellApp}>{sshForward()}</If>
              </View>
            </View>
          </View>
        </View>

        <DialogFooter testID={partID("footer")} class="sm:justify-between">
          <If
            when={!isNew()}
            else={
              <View />
            }
          >
            <Button
              testID={partID("delete")}
              size="sm"
              variant="ghost"
              class="text-status-error"
              disabled={busy()}
              onPress={() => void run(props.onDelete)}
            >
              <Text>
                {props.target?.source === "shared"
                  ? t("settings.projects.actions.menu.deleteForEveryone")
                  : t("settings.projects.actions.menu.delete")}
              </Text>
            </Button>
          </If>
          <View class="flex-col-reverse gap-2 sm:flex-row">
            <Button testID={partID("cancel")} size="sm" variant="outline" onPress={() => props.onOpenChange(false)}>
              <Text>{t("dialog.common.actions.cancel")}</Text>
            </Button>
            <Button testID={partID("save")} size="sm" disabled={!canSave()} onPress={() => void save()}>
              <Text>{t("settings.projects.actionEditor.save")}</Text>
            </Button>
          </View>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
