import { computed, effect, Text, signal, untracked, View } from "nsh";
import type { JSX } from "nsh";

import { mcpSkillServer, skillDeletionTarget } from "@/components/sections/skills/skillLocations";
import { matchesRankQuery } from "@/lib/search/fuzzySearch";
import type { DiscoveredSkill, useSkillsStore } from "@/stores/useSkillsStore";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { ContextMenu, ContextMenuItem } from "./context-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { McpSkillsCheckbox, type McpSkillsCheckboxProps } from "./mcp-skills-checkbox";
import { ScrollableOverlay } from "./scrollable-overlay";
import { SettingsProjectSelector } from "./settings-project-selector";
import type { SettingsProjectSelectorProps } from "./settings-project-selector";
import { SETTINGS_SECTION_TITLE_CLASS, SettingsAnchorGate } from "./settings-section";
import { SettingsSidebarNoMatches, SettingsSidebarSearch } from "./settings-sidebar-search";
import { SidebarGroup } from "./sidebar-group";
import { toast } from "./toast";
import { TooltipContent } from "./tooltip";

type Store = ReturnType<typeof useSkillsStore.getState>;
type SkillOffReason = "switch" | "policy" | null;
type PendingSkill = { skill: DiscoveredSkill; directory: string | null };

export type SkillsSidebarProps = {
  onItemSelect?: () => void;
  settingsDirectory?: string | null;
  projectSelector?: SettingsProjectSelectorProps;
  skills?: readonly DiscoveredSkill[];
  selectedSkillName?: string | null;
  setSelectedSkill?: Store["setSelectedSkill"];
  setSkillDraft?: Store["setSkillDraft"];
  loadSkills?: Store["loadSkills"];
  invalidateSkillsLoadCache?: (directory: string | null) => void;
  mcpSkillsSetting?: McpSkillsCheckboxProps["mcpSkillsSetting"];
  deleteSkill?: Store["deleteSkill"];
  renameSkill?: Store["renameSkill"];
  getSkillDetail?: Store["getSkillDetail"];
  skillOffReason?: (skill: DiscoveredSkill) => SkillOffReason;
  isMobile?: boolean;
  hasFinePointer?: boolean;
  testID?: string;
};

const part = (id: string | undefined, suffix: string) => id ? `${id}-${suffix}` : undefined;
const emptySkills: readonly DiscoveredSkill[] = [];
const builtIn = (skill: DiscoveredSkill) => skill.path === "<built-in>";
const renamable = (skill: DiscoveredSkill) => !builtIn(skill) && skill.renamable === true;
const sortSkills = (a: DiscoveredSkill, b: DiscoveredSkill) => a.name.localeCompare(b.name);

function groupSkillsByFolder(list: readonly DiscoveredSkill[]) {
  const groups = new Map<string, DiscoveredSkill[]>();
  const ungrouped: DiscoveredSkill[] = [];
  for (const skill of list) {
    const name = mcpSkillServer(skill) ?? skill.group;
    if (!name) {
      ungrouped.push(skill);
      continue;
    }
    const group = groups.get(name);
    if (group) group.push(skill);
    else groups.set(name, [skill]);
  }
  return {
    sortedGroups: Array.from(groups, ([name, skills]) => ({ name, skills: skills.sort(sortSkills) })).sort((a, b) => a.name.localeCompare(b.name)),
    ungrouped: ungrouped.sort(sortSkills),
  };
}

function SkillListItem(props: {
  skill: DiscoveredSkill;
  off: SkillOffReason;
  selected: boolean;
  menuOpen: boolean;
  isMobile: boolean;
  hasFinePointer: boolean;
  onMenuOpenChange: (open: boolean) => void;
  onSelect: () => void;
  onRename: () => void;
  onDelete: () => void;
  onDuplicate: () => void;
  testID?: string;
}) {
  const contextMenuOpen = signal(false);
  const menu = (Item: typeof DropdownMenuItem) => (
    <>
      {renamable(props.skill) ? <Item testID={part(props.testID, "rename")} icon="edit" label={t("settings.common.actions.rename")} onSelect={props.onRename} /> : null}
      <Item testID={part(props.testID, "duplicate")} icon="file-copy" label={t("settings.common.actions.duplicate")} onSelect={props.onDuplicate} />
      <Item testID={part(props.testID, "delete")} icon="delete-bin" label={t("settings.common.actions.delete")} variant="destructive" onSelect={props.onDelete} />
    </>
  );
  const row = () => (
    <View testID={props.testID} class={`group min-w-0 flex-row items-center rounded-md px-1.5 py-1 transition-all duration-200 select-none ${props.selected ? "bg-interactive-selection" : "hover:bg-interactive-hover"}`}>
      <View testID={part(props.testID, "select")} role="button" accessibilityLabel={props.skill.name} accessibilityState={{ selected: props.selected }} onPress={props.onSelect} class="min-w-0 max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:items-start flex-1 flex-row items-center gap-1.5 rounded-sm focus-visible:ring-2 focus-visible:ring-ring">
        <Text class={`min-w-0 truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] ${props.off ? "text-muted-foreground" : "text-foreground"}`}>{props.skill.name}</Text>
        {props.off === "switch" ? <Text class="shrink-0 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground" tooltip={<TooltipContent><Text>{t("settings.skills.sidebar.switchedOffHint")}</Text></TooltipContent>}>{t("settings.skills.sidebar.switchedOff")}</Text> : null}
        {props.off === "policy" ? <Text class="shrink-0 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-warning" tooltip={<TooltipContent><Text>{t("settings.skills.sidebar.blockedByPolicyHint")}</Text></TooltipContent>}>{t("settings.skills.sidebar.blockedByPolicy")}</Text> : null}
      </View>
      {!builtIn(props.skill) && !props.hasFinePointer ? (
        <DropdownMenu open={props.menuOpen} onOpenChange={(open) => { if (open) contextMenuOpen.set(false); props.onMenuOpenChange(open); }} align="end" contentClass="min-w-20" trigger={
          <Button testID={part(props.testID, "menu")} size="sm" variant="ghost" accessibilityLabel={t("chat.messageBody.actions.moreActions")} class="-me-1 h-6 w-6 shrink-0 px-0 opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100 pointer-fine:hidden">
            <Icon name="more" class="size-4" />
          </Button>
        }>
          {menu(DropdownMenuItem)}
        </DropdownMenu>
      ) : null}
    </View>
  );
  return (
    <If when={!builtIn(props.skill) && !props.isMobile} else={row()}>
      <ContextMenu open={contextMenuOpen()} onOpenChange={(open) => {
        if (open) props.onMenuOpenChange(false);
        contextMenuOpen.set(open);
      }} trigger={row()} triggerTestID={part(props.testID, "context")} popupClass="min-w-20">
        {menu(ContextMenuItem)}
      </ContextMenu>
    </If>
  );
}

export function SkillsSidebar(props: SkillsSidebarProps) {
  const query = signal("");
  const renameDialog = signal<PendingSkill | null>(null);
  const renameName = signal("");
  const deleteDialog = signal<DiscoveredSkill | null>(null);
  const isDeletePending = signal(false);
  const openMenuSkill = signal<string | null>(null);
  const ownSelection = signal<string | null>(null);
  let renaming = false;
  const skills = () => props.skills ?? emptySkills;
  const directory = () => props.settingsDirectory ?? null;
  const shown = computed(() => {
    const list = skills().filter((skill) => matchesRankQuery([skill.name, skill.description], query()));
    return {
      project: groupSkillsByFolder(list.filter((skill) => skill.scope === "project")),
      user: groupSkillsByFolder(list.filter((skill) => skill.scope === "user")),
      any: list.length > 0,
    };
  });
  effect(() => {
    const load = props.loadSkills;
    const current = directory();
    untracked(() => void load?.(current));
  });

  const select = (name: string, notify: boolean) => {
    ownSelection.set(name);
    props.setSelectedSkill?.(name);
    if (notify) props.onItemSelect?.();
  };
  const create = () => {
    const list = new Set(skills().map((skill) => skill.name));
    let name = "new-skill";
    let index = 1;
    while (list.has(name)) name = `new-skill-${index++}`;
    props.setSkillDraft?.({ name, scope: "user", source: "opencode", description: "" });
    select(name, true);
  };
  const duplicate = async (skill: DiscoveredSkill) => {
    if (builtIn(skill)) return;
    const requestDirectory = directory();
    const detail = await props.getSkillDetail?.(skill.name, requestDirectory);
    if (requestDirectory !== directory()) return;
    if (!detail) {
      toast.error(t("settings.skills.sidebar.toast.duplicateLoadFailed"));
      return;
    }
    const names = new Set(skills().map(({ name }) => name));
    let name = `${skill.name}-copy`;
    let copy = 2;
    while (names.has(name)) name = `${skill.name}-copy-${copy++}`;
    props.setSkillDraft?.({ name, scope: skill.scope || "user", source: skill.source || "opencode", description: "", instructions: "" });
    select(name, false);
  };
  const openRename = (skill: DiscoveredSkill) => {
    if (!renamable(skill)) return;
    renameName.set(skill.name);
    renameDialog.set({ skill, directory: directory() });
  };
  const rename = async () => {
    const pending = renameDialog();
    if (!pending || renaming || !renamable(pending.skill)) return;
    const name = renameName().trim().replace(/\s+/g, "-").toLowerCase();
    if (!name) {
      toast.error(t("settings.skills.page.toast.skillNameRequired"));
      return;
    }
    if (name === pending.skill.name) {
      renameDialog.set(null);
      return;
    }
    if (skills().some((skill) => skill.name === name)) {
      toast.error(t("settings.skills.page.toast.skillExists"));
      return;
    }
    renaming = true;
    try {
      if (await props.renameSkill?.(pending.skill.name, name, pending.directory)) {
        toast.success(t("settings.skills.sidebar.toast.skillRenamed", { name }));
        if (pending.directory === directory()) select(name, false);
      } else {
        toast.error(t("settings.skills.sidebar.toast.renameFailed"));
      }
    } catch {
      toast.error(t("settings.skills.sidebar.toast.renameFailed"));
    } finally {
      renaming = false;
      if (renameDialog() === pending) renameDialog.set(null);
    }
  };
  const remove = async () => {
    const pending = deleteDialog();
    if (!pending || isDeletePending()) return;
    if (builtIn(pending) || !skills().some((skill) => skill.path === pending.path && skill.name === pending.name
      && skill.scope === pending.scope && skill.source === pending.source)) {
      deleteDialog.set(null);
      return;
    }
    const target = skillDeletionTarget(pending, directory());
    isDeletePending.set(true);
    try {
      if (target && await props.deleteSkill?.(target.name, target.directory, target.location)) {
        toast.success(t("settings.skills.sidebar.toast.skillDeleted", { name: pending.name }));
        deleteDialog.set(null);
      } else {
        toast.error(t("settings.skills.sidebar.toast.deleteSkillFailed"));
      }
    } catch {
      toast.error(t("settings.skills.sidebar.toast.deleteSkillFailed"));
    } finally {
      isDeletePending.set(false);
    }
  };
  const rows = (list: () => readonly DiscoveredSkill[]): JSX.Element => (
    <Each of={list()} key={(skill) => skill.name}>
      {(skill) => (
        <SkillListItem testID={part(props.testID, `skill-${skill().name}`)} skill={skill()} off={props.skillOffReason?.(skill()) ?? null}
          selected={(props.selectedSkillName === undefined ? ownSelection() : props.selectedSkillName) === skill().name}
          menuOpen={openMenuSkill() === skill().name} isMobile={props.isMobile ?? false} hasFinePointer={props.hasFinePointer ?? true}
          onMenuOpenChange={(open) => openMenuSkill.set(open ? skill().name : null)} onSelect={() => select(skill().name, true)}
          onRename={() => openRename(skill())} onDelete={() => { if (!builtIn(skill())) deleteDialog.set(skill()); }}
          onDuplicate={() => void duplicate(skill())} />
      )}
    </Each>
  );
  const group = (scope: "project" | "user"): JSX.Element => {
    const data = () => shown()[scope];
    return (
      <If when={data().sortedGroups.length > 0 || data().ungrouped.length > 0}>
        <Text class={`px-2 pb-1.5 text-[12px] leading-[16px] font-semibold uppercase tracking-wide text-muted-foreground ${scope === "project" ? "pt-2" : "pt-3"}`}>
          {t(scope === "project" ? "settings.skills.sidebar.section.project" : "settings.skills.sidebar.section.user")}
        </Text>
        <Each of={data().sortedGroups} key={(entry) => entry.name}>
          {(entry) => (
            <SidebarGroup testID={part(props.testID, `${scope}-${entry().name}`)} label={entry().name} count={entry().skills.length} storageKey={`${scope}-skills`}>
              {rows(() => entry().skills)}
            </SidebarGroup>
          )}
        </Each>
        {rows(() => data().ungrouped)}
      </If>
    );
  };
  const closeDelete = () => { if (!isDeletePending()) deleteDialog.set(null); };
  const cancelClass = "text-foreground hover:bg-interactive-hover hover:text-foreground";

  return (
    <View testID={props.testID} class="h-full min-h-0 flex-col bg-background">
      <View testID={part(props.testID, "header")} class="border-b border-edge px-3 pb-3 pt-4">
        <Text class={`mb-3 ${SETTINGS_SECTION_TITLE_CLASS}`}>{t("settings.skills.sidebar.title")}</Text>
        <SettingsProjectSelector {...props.projectSelector} className="mb-3" />
        <View class="flex-row items-center justify-between gap-2">
          <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("settings.skills.sidebar.total", { count: skills().length })}</Text>
          <Button testID={part(props.testID, "create")} variant="ghost" size="sm" accessibilityLabel={t("settings.skills.page.actions.createSkill")} onPress={create} class="-my-1 size-7 px-0 text-muted-foreground">
            <Icon name="add" class="size-4" />
          </Button>
        </View>
        {skills().length > 0 ? <SettingsSidebarSearch testID={part(props.testID, "search")} value={query()} onChange={query.set} /> : null}
        <SettingsAnchorGate id="skills.mcp">
          <McpSkillsCheckbox testID={part(props.testID, "mcp")} mcpSkillsSetting={props.mcpSkillsSetting} onChanged={() => {
            const current = directory();
            props.invalidateSkillsLoadCache?.(current);
            void props.loadSkills?.(current);
          }} />
        </SettingsAnchorGate>
      </View>
      <ScrollableOverlay outerClass="min-h-0 flex-1" contentClass="gap-1 px-3 py-2" disableHorizontal>
        <If when={skills().length > 0} else={(
          <View testID={part(props.testID, "empty")} class="items-center px-4 py-12 text-muted-foreground">
            <Icon name="book-open" class="mb-3 size-10 opacity-50" />
            <Text class="text-center text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium">{t("settings.skills.sidebar.empty.title")}</Text>
            <Text class="mt-1 text-center text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] opacity-75">{t("settings.skills.sidebar.empty.description")}</Text>
          </View>
        )}>
          <If when={shown().any} else={<SettingsSidebarNoMatches testID={part(props.testID, "no-matches")} query={query()} />}>
            <>{group("project")}{group("user")}</>
          </If>
        </If>
      </ScrollableOverlay>
      <Dialog open={deleteDialog() !== null} onOpenChange={(open) => { if (!open) closeDelete(); }}>
        <DialogContent testID={part(props.testID, "delete-dialog")} class="max-w-md" closeOnEscape={!isDeletePending()} closeOnBackdropPress={!isDeletePending()}>
          <DialogHeader>
            <DialogTitle>{t("settings.skills.sidebar.deleteDialog.title")}</DialogTitle>
            <DialogDescription>{t("settings.skills.sidebar.deleteDialog.description", { name: deleteDialog()?.name ?? "" })}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button testID={part(props.testID, "delete-cancel")} size="sm" class={cancelClass} variant="ghost" onPress={closeDelete} disabled={isDeletePending()} label={t("settings.common.actions.cancel")} />
            <Button testID={part(props.testID, "delete-confirm")} size="sm" onPress={() => void remove()} disabled={isDeletePending()} label={t("settings.common.actions.delete")} />
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={renameDialog() !== null} onOpenChange={(open) => { if (!open) renameDialog.set(null); }}>
        <DialogContent testID={part(props.testID, "rename-dialog")} closeOnEscape closeOnBackdropPress>
          <DialogHeader>
            <DialogTitle>{t("settings.skills.sidebar.renameDialog.title")}</DialogTitle>
            <DialogDescription>{t("settings.skills.sidebar.renameDialog.description", { name: renameDialog()?.skill.name ?? "" })}</DialogDescription>
          </DialogHeader>
          <Input testID={part(props.testID, "rename-input")} autoFocus value={renameName()} onChange={renameName.set} onSubmit={() => void rename()} placeholder={t("settings.skills.sidebar.renameDialog.placeholder")} class="text-foreground" />
          <DialogFooter>
            <Button testID={part(props.testID, "rename-cancel")} size="sm" class={cancelClass} variant="ghost" onPress={() => renameDialog.set(null)} label={t("settings.common.actions.cancel")} />
            <Button testID={part(props.testID, "rename-confirm")} size="sm" onPress={() => void rename()} label={t("settings.common.actions.rename")} />
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </View>
  );
}
