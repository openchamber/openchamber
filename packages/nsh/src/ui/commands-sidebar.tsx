import { computed, effect, signal, Text, untracked, View } from "nsh";

import { matchesRankQuery } from "@/lib/search/fuzzySearch";
import type { Command, useCommandsStore } from "@/stores/useCommandsStore";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { ContextMenu, ContextMenuItem } from "./context-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { ScrollableOverlay } from "./scrollable-overlay";
import { SettingsProjectSelector, type SettingsProjectSelectorProps } from "./settings-project-selector";
import { SETTINGS_SECTION_TITLE_CLASS } from "./settings-section";
import { SettingsSidebarNoMatches, SettingsSidebarSearch } from "./settings-sidebar-search";
import { toast } from "./toast";

type CommandActions = Pick<ReturnType<typeof useCommandsStore.getState>, "setSelectedCommand" | "setCommandDraft" | "createCommand" | "deleteCommand" | "loadCommands">;
type ConfirmAction = "delete" | "reset";
type TargetCommand = { command: Command; directory: string | null };

export type CommandsSidebarProps = Partial<CommandActions> & {
  onItemSelect?: () => void;
  commands?: readonly Command[];
  skills?: readonly { name: string }[];
  selectedCommandName?: string | null;
  settingsDirectory?: string | null;
  loadSkills?: (directory?: string | null) => Promise<boolean>;
  isBuiltIn?: (command: Command) => boolean;
  isMobile?: boolean;
  projectSelectorProps?: SettingsProjectSelectorProps;
  renameSuccessMessage?: (name: string) => string;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const id = (testID: string | undefined, part: string) => testID ? `${testID}-${part}` : undefined;

export function CommandsSidebar(props: CommandsSidebarProps) {
  const query = signal("");
  const rename = signal<TargetCommand | null>(null);
  const renameName = signal("");
  const confirm = signal<(TargetCommand & { action: ConfirmAction }) | null>(null);
  const pending = signal(false);
  const renaming = signal(false);
  const openMenu = signal<string | null>(null);
  const owner = () => props.settingsDirectory ?? null;
  const name = (part: string) => id(props.testID, part);
  const commands = () => props.commands ?? [];
  const isBuiltIn = (command: Command) => props.isBuiltIn?.(command) ?? command.isBuiltIn === true;
  const skills = computed(() => new Set(props.skills?.map((skill) => skill.name)));
  const unique = computed(() => commands().filter((command) => !skills().has(command.name)));
  const shown = computed(() => unique().filter((command) => matchesRankQuery([command.name, command.description], query())));
  const builtIn = computed(() => shown().filter(isBuiltIn).sort((first, second) => first.name.localeCompare(second.name)));
  const custom = computed(() => shown().filter((command) => !isBuiltIn(command)).sort((first, second) => first.name.localeCompare(second.name)));
  effect(() => {
    const directory = owner();
    const loadCommands = props.loadCommands;
    const loadSkills = props.loadSkills;
    untracked(() => {
      void loadCommands?.(directory);
      void loadSkills?.(directory);
    });
  });
  effect(() => {
    const selected = props.selectedCommandName;
    if (selected && skills().has(selected)) untracked(() => props.setSelectedCommand?.(null));
  });

  function create() {
    const base = "new-command";
    let next = base;
    let counter = 1;
    while (commands().some((command) => command.name === next)) next = `${base}-${counter++}`;
    props.setCommandDraft?.({ name: next, scope: "user" });
    props.setSelectedCommand?.(next);
    props.onItemSelect?.();
  }

  function duplicate(command: Command) {
    const base = `${command.name}-copy`;
    let next = base;
    let counter = 1;
    while (commands().some((entry) => entry.name === next)) next = `${base}-${++counter}`;
    props.setCommandDraft?.({ name: next, scope: command.scope || "user", description: command.description, template: command.template, agent: command.agent, model: command.model, subagent: command.subagent });
    props.setSelectedCommand?.(next);
  }

  function openConfirm(command: Command, action: ConfirmAction) {
    if (action === "delete" && isBuiltIn(command)) {
      toast.error(t("settings.commands.sidebar.toast.builtInCannotDelete"));
      return;
    }
    if (action === "reset" && !isBuiltIn(command)) return;
    confirm.set({ command, action, directory: owner() });
  }

  async function performConfirm() {
    const target = confirm();
    if (!target || pending()) return;
    pending.set(true);
    try {
      const { command, action, directory } = target;
      if (await props.deleteCommand?.(command.name, directory)) {
        toast.success(t(action === "delete" ? "settings.commands.sidebar.toast.commandDeleted" : "settings.commands.sidebar.toast.commandReset", { name: command.name }));
        confirm.set(null);
      } else {
        toast.error(t(action === "delete" ? "settings.commands.sidebar.toast.deleteFailed" : "settings.commands.sidebar.toast.resetFailed"));
      }
    } finally {
      pending.set(false);
    }
  }

  async function performRename() {
    const target = rename();
    if (!target || renaming()) return;
    const next = renameName().trim().replace(/\s+/g, "-");
    if (!next) {
      toast.error(t("settings.commands.sidebar.toast.commandNameRequired"));
      return;
    }
    if (next === target.command.name) {
      rename.set(null);
      return;
    }
    if (owner() === target.directory && commands().some((command) => command.name === next)) {
      toast.error(t("settings.commands.sidebar.toast.commandExists"));
      return;
    }
    renaming.set(true);
    const { command, directory } = target;
    try {
      const created = await props.createCommand?.({ name: next, description: command.description, template: command.template, agent: command.agent, model: command.model, subagent: command.subagent, scope: command.scope }, directory);
      if (!created) {
        toast.error(t("settings.commands.sidebar.toast.renameFailed"));
        return;
      }
      if (!await props.deleteCommand?.(command.name, directory)) {
        toast.error(t("settings.commands.sidebar.toast.removeOldAfterRenameFailed"));
        return;
      }
      toast.success(props.renameSuccessMessage?.(next) ?? t("settings.commands.page.toast.created"));
      if (owner() === directory) props.setSelectedCommand?.(next);
    } finally {
      renaming.set(false);
      rename.set(null);
    }
  }

  const list = (items: () => readonly Command[], builtin: boolean) => (
    <If when={items().length > 0}>
      <Text class={`px-2 pb-1.5 ${builtin ? "pt-2" : "pt-3"} text-xs font-semibold uppercase tracking-wide text-muted-foreground`}>
        {t(builtin ? "settings.commands.sidebar.section.builtIn" : "settings.commands.sidebar.section.custom")}
      </Text>
      <Each of={items()} key={(command) => command.name}>
        {(command) => (
          <CommandRow
            testID={name(command().name)}
            command={command()}
            selected={props.selectedCommandName === command().name}
            builtin={builtin}
            mobile={props.isMobile === true}
            menuOpen={openMenu() === command().name}
            onMenuOpenChange={(open) => openMenu.set(open ? command().name : null)}
            onSelect={() => { props.setSelectedCommand?.(command().name); props.onItemSelect?.(); }}
            onDuplicate={() => duplicate(command())}
            onRename={() => { renameName.set(command().name); rename.set({ command: command(), directory: owner() }); }}
            onConfirm={() => openConfirm(command(), builtin ? "reset" : "delete")}
          />
        )}
      </Each>
    </If>
  );

  return (
    <View testID={props.testID} class="h-full flex-col bg-background">
      <View class="border-b border-oc-edge px-3 pb-3 pt-4">
        <Text role="header" class={`${SETTINGS_SECTION_TITLE_CLASS} mb-3`}>{t("settings.commands.sidebar.title")}</Text>
        <SettingsProjectSelector {...props.projectSelectorProps} className="mb-3" testID={name("project")} />
        <View class="flex-row items-center justify-between gap-2">
          <Text class={`${META} text-muted-foreground`}>{t("settings.commands.sidebar.total", { count: unique().length })}</Text>
          <Button testID={name("create")} size="sm" variant="ghost" class="-my-1 h-7 w-7 px-0 text-muted-foreground" accessibilityLabel={t("settings.commands.page.title.new")} onPress={create}>
            <Icon name="add" class="size-4" />
          </Button>
        </View>
        <If when={unique().length > 0}><SettingsSidebarSearch testID={name("search")} value={query()} onChange={(next: string) => query.set(next)} /></If>
      </View>
      <ScrollableOverlay outerClass="flex-1 min-h-0" class="px-3 py-2" contentClass="gap-1">
        <If when={unique().length === 0}>
          <View testID={name("empty")} class="items-center px-4 py-12 text-center text-muted-foreground">
            <Icon name="terminal-box" class="mb-3 size-10 opacity-50" />
            <Text class="text-[13px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium">{t("settings.commands.sidebar.empty.title")}</Text>
            <Text class={`${META} mt-1 opacity-75`}>{t("settings.commands.sidebar.empty.description")}</Text>
          </View>
        </If>
        <If when={unique().length > 0 && shown().length === 0}><SettingsSidebarNoMatches query={query()} /></If>
        {list(builtIn, true)}
        {list(custom, false)}
      </ScrollableOverlay>
      <Dialog open={confirm() !== null} onOpenChange={(open) => { if (!open && !pending()) confirm.set(null); }}>
        <DialogContent testID={name("confirm")} class="max-w-md" closeOnEscape={!pending()} closeOnBackdropPress={!pending()}>
          <DialogHeader>
            <DialogTitle>{t(confirm()?.action === "delete" ? "settings.commands.sidebar.dialog.deleteTitle" : "settings.commands.sidebar.dialog.resetTitle")}</DialogTitle>
            <DialogDescription>{t(confirm()?.action === "delete" ? "settings.commands.sidebar.dialog.deleteDescription" : "settings.commands.sidebar.dialog.resetDescription", { name: confirm()?.command.name ?? "" })}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button testID={name("confirm-cancel")} size="sm" variant="ghost" onPress={() => confirm.set(null)} disabled={pending()} label={t("settings.common.actions.cancel")} />
            <Button testID={name("confirm-action")} size="sm" onPress={() => void performConfirm()} disabled={pending()} label={t(confirm()?.action === "delete" ? "settings.common.actions.delete" : "settings.common.actions.reset")} />
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={rename() !== null} onOpenChange={(open) => { if (!open && !renaming()) rename.set(null); }}>
        <DialogContent testID={name("rename")} closeOnEscape={!renaming()} closeOnBackdropPress={!renaming()}>
          <DialogHeader>
            <DialogTitle>{t("settings.commands.sidebar.renameDialog.title")}</DialogTitle>
            <DialogDescription>{t("settings.commands.sidebar.renameDialog.description", { name: rename()?.command.name ?? "" })}</DialogDescription>
          </DialogHeader>
          <Input testID={name("rename-field")} value={renameName()} onChange={(value) => renameName.set(value)} label={t("settings.commands.sidebar.renameDialog.placeholder")} placeholder={t("settings.commands.sidebar.renameDialog.placeholder")} onSubmit={() => void performRename()} disabled={renaming()} />
          <DialogFooter>
            <Button testID={name("rename-cancel")} size="sm" variant="ghost" onPress={() => rename.set(null)} disabled={renaming()} label={t("settings.common.actions.cancel")} />
            <Button testID={name("rename-action")} size="sm" onPress={() => void performRename()} disabled={renaming()} label={t("settings.common.actions.rename")} />
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </View>
  );
}

function CommandRow(props: {
  command: Command; selected: boolean; builtin: boolean; mobile: boolean; menuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void; onSelect: () => void; onDuplicate: () => void; onRename: () => void; onConfirm: () => void; testID?: string;
}) {
  const contextOpen = signal(false);
  const part = (name: string) => id(props.testID, name);
  const items = (Item: typeof DropdownMenuItem) => (
    <>
      {!props.builtin ? (
        <Item testID={part("menu-rename")} label={t("settings.common.actions.rename")} onSelect={props.onRename}>
          <Icon name="edit" class="me-px size-4" /><Text>{t("settings.common.actions.rename")}</Text>
        </Item>
      ) : null}
      <Item testID={part("menu-duplicate")} label={t("settings.common.actions.duplicate")} onSelect={props.onDuplicate}>
        <Icon name="file-copy" class="me-px size-4" /><Text>{t("settings.common.actions.duplicate")}</Text>
      </Item>
      <Item testID={part(props.builtin ? "menu-reset" : "menu-delete")} variant={props.builtin ? "default" : "destructive"} label={t(props.builtin ? "settings.common.actions.reset" : "settings.common.actions.delete")} onSelect={props.onConfirm}>
        <Icon name={props.builtin ? "restart" : "delete-bin"} class="me-px size-4" />
        <Text>{t(props.builtin ? "settings.common.actions.reset" : "settings.common.actions.delete")}</Text>
      </Item>
    </>
  );
  return (
    <ContextMenu open={contextOpen()} onOpenChange={(open) => contextOpen.set(open)} popupClass="min-w-20" triggerTestID={part("context")} trigger={(
      <View testID={props.testID} class={`group min-w-0 flex-row items-center rounded-md px-1.5 py-1 transition-all duration-200 select-none ${props.selected ? "bg-interactive-selection" : "hover:bg-interactive-hover"}`}>
        <View focusable role="button" accessibilityState={{ selected: props.selected }} accessibilityLabel={`/${props.command.name}`} testID={part("select")} onPress={props.onSelect} class="min-w-0 flex-1 rounded-sm text-start focus-visible:ring-2 focus-visible:ring-ring">
          <View class="flex-row items-center gap-2">
            <Text class="min-w-0 truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-normal text-foreground">{`/${props.command.name}`}</Text>
            {props.builtin || props.command.scope ? (
              <Text class="shrink-0 rounded border border-oc-edge bg-muted px-1 pb-px text-[12px] leading-[12px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[16px] text-muted-foreground">
                {props.builtin ? t("settings.agents.sidebar.badge.system") : props.command.scope}
              </Text>
            ) : null}
          </View>
          {props.command.description ? <Text class="truncate text-[12px] leading-tight max-[1025px]:pointer-coarse:text-[16px] text-muted-foreground">{props.command.description}</Text> : null}
        </View>
        {props.mobile ? (
          <DropdownMenu testID={part("dropdown")} align="end" contentClass="min-w-20" open={props.menuOpen} onOpenChange={(open) => { if (open) contextOpen.set(false); props.onMenuOpenChange(open); }} trigger={(
            <Button testID={part("more")} size="sm" variant="ghost" accessibilityLabel={t("rightSidebar.contextNotesTodo.actions.more")} class="-me-1 h-6 w-6 shrink-0 px-0 opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100 pointer-fine:hidden">
              <Icon name="more" class="size-4" />
            </Button>
          )}>{items(DropdownMenuItem)}</DropdownMenu>
        ) : null}
      </View>
    )}>{items(ContextMenuItem)}</ContextMenu>
  );
}
