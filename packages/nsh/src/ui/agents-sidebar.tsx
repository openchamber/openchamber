import { computed, effect, signal, Text, untracked, View } from "nsh";

import { isPrimaryMode } from "@/components/chat/mobileControlsUtils";
import { matchesRankQuery } from "@/lib/search/fuzzySearch";
import type { AgentWithExtras, selectDisabledAgentsForDirectory, useAgentsStore } from "@/stores/useAgentsStore";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { ContextMenu } from "./context-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { ScrollableOverlay } from "./scrollable-overlay";
import { SettingsProjectSelector } from "./settings-project-selector";
import type { SettingsProjectSelectorProps } from "./settings-project-selector";
import { SETTINGS_SECTION_TITLE_CLASS } from "./settings-section";
import { SettingsSidebarNoMatches, SettingsSidebarSearch } from "./settings-sidebar-search";
import { SidebarGroup } from "./sidebar-group";
import { toast } from "./toast";

export type SidebarAgent = AgentWithExtras & { builtIn: boolean; manageable: boolean; isHidden: boolean };
type AgentsState = ReturnType<typeof useAgentsStore.getState>;
export type SidebarAgentActions = Pick<AgentsState, "setSelectedAgent" | "setAgentDraft" | "createAgent" | "deleteAgent" | "loadAgents" | "loadDisabledAgents" | "updateAgent" | "fetchAgentEntity">;

export type AgentsSidebarProps = {
  onItemSelect?: () => void;
  query?: string;
  onQueryChange?: (query: string) => void;
  agents?: readonly SidebarAgent[];
  disabledAgents?: ReturnType<typeof selectDisabledAgentsForDirectory>;
  selectedAgentName?: string | null;
  directory?: string | null;
  actions?: SidebarAgentActions;
  projectSelector?: SettingsProjectSelectorProps;
  hasFinePointer?: boolean;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const LABEL = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const GROUP = "px-2 pb-1.5 pt-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground";
const MODE_ICON = { primary: "ai-agent", all: "ai-agent-fill", subagent: "robot" } as const;

function AgentRow(props: {
  agent: SidebarAgent;
  selected: boolean;
  onSelect: () => void;
  rename?: () => void;
  duplicate: () => void;
  disable?: () => void;
  remove?: () => void;
  menuOpen: boolean;
  setMenu: (open: boolean) => void;
  hasFinePointer: boolean;
  testID?: string;
}) {
  const contextOpen = signal(false);
  const part = (id: string) => props.testID ? `${props.testID}-${id}` : undefined;
  const items = (menu: string) => <>
    {props.rename ? <DropdownMenuItem testID={part(`${menu}-rename`)} label={t("settings.common.actions.rename")} icon="edit" onSelect={props.rename} /> : null}
    <DropdownMenuItem testID={part(`${menu}-duplicate`)} label={t("settings.common.actions.duplicate")} icon="file-copy" onSelect={props.duplicate} />
    {props.disable ? <DropdownMenuItem testID={part(`${menu}-disable`)} label={t("settings.agents.sidebar.actions.disable")} icon="eye-off" onSelect={props.disable} /> : null}
    {props.remove ? <DropdownMenuItem testID={part(`${menu}-delete`)} label={t("settings.common.actions.delete")} icon="delete-bin" variant="destructive" onSelect={props.remove} /> : null}
  </>;
  const badge = () => props.agent.builtIn ? t("settings.agents.sidebar.badge.system") : props.agent.scope;
  const icon = () => {
    const mode = props.agent.mode;
    return mode === "primary" || mode === "all" || mode === "subagent" ? MODE_ICON[mode] : null;
  };
  return (
    <ContextMenu
      triggerTestID={props.testID}
      triggerClass={`group relative flex-row items-center rounded-md px-1.5 py-1 transition-all duration-200 select-none ${props.selected ? "bg-interactive-selection" : "hover:bg-interactive-hover"}`}
      popupClass="w-fit min-w-20"
      open={contextOpen()}
      onOpenChange={contextOpen.set}
      disabled={!props.hasFinePointer}
      trigger={<View class="min-w-0 flex-1 flex-row items-center">
        <View testID={part("select")} role="button" focusable accessibilityLabel={[props.agent.name, badge(), props.agent.description].filter(Boolean).join(" ")} onPress={props.onSelect} class="min-w-0 flex-1 rounded-sm focus-visible:ring-2 focus-visible:ring-ring">
          <View class="flex-row items-center gap-1.5">
            <Text class={`${LABEL} truncate text-foreground`}>{props.agent.name}</Text>
            <If when={icon()}>{(name) => <Icon name={name()} class="size-3 text-primary" />}</If>
            {badge() ? <Text class="shrink-0 rounded border border-edge bg-muted px-1 pb-px text-[12px] leading-[12px] text-muted-foreground max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-none">{badge()}</Text> : null}
          </View>
          {props.agent.description ? <Text class="truncate text-[12px] leading-tight text-muted-foreground max-[1025px]:pointer-coarse:text-[16px]">{props.agent.description}</Text> : null}
        </View>
        <If when={!props.hasFinePointer}><DropdownMenu
          open={props.menuOpen}
          onOpenChange={(open) => { if (open) contextOpen.set(false); props.setMenu(open); }}
          align="end"
          contentClass="w-fit min-w-20"
          trigger={<Button testID={part("menu")} size="sm" variant="ghost" class="-me-1 size-6 shrink-0 px-0 opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100 pointer-fine:hidden"><Icon name="more" class="size-3.5" /></Button>}
        >{items("menu")}</DropdownMenu></If>
      </View>}
    >{items("context")}</ContextMenu>
  );
}

function freeName(base: string, taken: (name: string) => boolean, firstSuffix = 1) {
  let name = base;
  for (let index = firstSuffix; taken(name); index += 1) name = `${base}-${index}`;
  return name;
}

export function AgentsSidebar(props: AgentsSidebarProps) {
  const localQuery = signal("");
  const query = () => props.query ?? localQuery();
  const renameAgent = signal<SidebarAgent | null>(null);
  const newName = signal("");
  const deleteAgent = signal<SidebarAgent | null>(null);
  const deleting = signal(false);
  const pendingToggle = signal<string | null>(null);
  const menu = signal<string | null>(null);
  const part = (id: string) => props.testID ? `${props.testID}-${id}` : undefined;
  const nameTaken = (name: string) => props.agents?.some((agent) => agent.name === name) ?? false;

  effect(() => {
    const directory = props.directory;
    const actions = props.actions;
    untracked(() => {
      void actions?.loadAgents(directory);
      void actions?.loadDisabledAgents(directory);
    });
  });

  const select = (name: string) => {
    props.actions?.setSelectedAgent(name);
    props.onItemSelect?.();
  };
  const create = () => {
    const name = freeName("new-agent", nameTaken);
    props.actions?.setAgentDraft({ name, scope: "user" });
    select(name);
  };
  const toggle = async (name: string, disabled: boolean) => {
    const actions = props.actions;
    if (!actions) return;
    const selectedAtStart = props.selectedAgentName;
    pendingToggle.set(name);
    try {
      await actions.updateAgent(name, { disabled }, props.directory);
      if (disabled && selectedAtStart === name) actions.setSelectedAgent(null);
      toast.success(t(disabled ? "settings.agents.sidebar.toast.agentDisabled" : "settings.agents.sidebar.toast.agentEnabled", { name }));
    } catch {
      toast.error(t(disabled ? "settings.agents.sidebar.toast.disableFailed" : "settings.agents.sidebar.toast.enableFailed"));
    } finally {
      pendingToggle.set(null);
    }
  };
  const duplicate = async (agent: SidebarAgent) => {
    const actions = props.actions;
    if (!actions) return;
    const name = freeName(`${agent.name}-copy`, nameTaken, 2);
    const envelope = await actions.fetchAgentEntity(agent.name, props.directory);
    if (!envelope) { toast.error(t("settings.agents.sidebar.toast.renameFailed")); return; }
    const { config } = envelope;
    const body = config.request?.body;
    actions.setAgentDraft({ name, scope: envelope.scope ?? agent.scope ?? "user", description: config.description ?? undefined, model: config.model ?? null, system: config.system ?? undefined, steps: config.steps ?? undefined, temperature: body?.temperature, top_p: body?.top_p, mode: config.mode ?? agent.mode, permissions: config.permissions ?? undefined, hidden: config.hidden });
    select(name);
  };
  const remove = async () => {
    const agent = deleteAgent();
    const actions = props.actions;
    if (!agent || !actions || deleting()) return;
    deleting.set(true);
    try {
      const result = await actions.deleteAgent(agent.name, agent.scope, props.directory);
      if (result.ok) {
        toast.success(t("settings.agents.sidebar.toast.agentDeleted", { name: agent.name }));
        deleteAgent.set(null);
      } else toast.error(t("settings.agents.sidebar.toast.deleteFailed"));
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      toast.error(t(/built-in|not deletable|not found/i.test(message) ? "settings.agents.sidebar.toast.definitionNotFound" : "settings.agents.sidebar.toast.deleteFailed"));
    } finally { deleting.set(false); }
  };
  const rename = async () => {
    const agent = renameAgent();
    const actions = props.actions;
    if (!agent || !actions) return;
    const name = newName().trim().replace(/\s+/g, "-");
    if (!name) { toast.error(t("settings.agents.sidebar.toast.agentNameRequired")); return; }
    if (name === agent.name) { renameAgent.set(null); return; }
    if (nameTaken(name)) { toast.error(t("settings.agents.sidebar.toast.agentExists")); return; }
    const directory = props.directory;
    const envelope = await actions.fetchAgentEntity(agent.name, directory);
    if (!envelope) { toast.error(t("settings.agents.sidebar.toast.renameFailed")); return; }
    const created = await actions.createAgent({ ...envelope.config, name, scope: envelope.scope ?? agent.scope }, directory);
    if (created.ok) {
      const result = await actions.deleteAgent(agent.name, agent.scope, directory);
      if (result.ok) {
        toast.success(t("settings.agents.sidebar.toast.agentRenamed", { name }));
        actions.setSelectedAgent(name);
      } else toast.error(t("settings.agents.sidebar.toast.removeOldAfterRenameFailed"));
    } else toast.error(t("settings.agents.sidebar.toast.renameFailed"));
    renameAgent.set(null);
  };

  const matches = (agent: { name: string; description?: string | null }) => matchesRankQuery([agent.name, agent.description], query());
  const disabled = () => props.disabledAgents ?? [];
  const manageable = computed(() => {
    const disabledNames = new Set(disabled().map((agent) => agent.name));
    return (props.agents ?? []).filter((agent) => agent.manageable && !disabledNames.has(agent.name));
  });
  const shown = computed(() => manageable().filter(matches));
  const shownDisabled = computed(() => disabled().filter(matches));
  const builtIn = computed(() => shown().filter((agent) => agent.builtIn));
  const custom = computed(() => shown().filter((agent) => !agent.builtIn));
  const ungrouped = computed(() => custom().filter((agent) => !agent.group));
  const groups = computed(() => {
    const byName = new Map<string, SidebarAgent[]>();
    for (const agent of custom()) {
      if (!agent.group) continue;
      const group = byName.get(agent.group);
      if (group) group.push(agent);
      else byName.set(agent.group, [agent]);
    }
    return [...byName.entries()].map(([name, entries]) => ({ name, entries })).sort((a, b) => a.name.localeCompare(b.name));
  });
  const primaryCount = computed(() => (props.agents ?? []).filter((agent) => isPrimaryMode(agent.mode) && !agent.isHidden).length);
  const canDisable = (agent: SidebarAgent) => !(isPrimaryMode(agent.mode) && !agent.isHidden && primaryCount() <= 1);

  const rows = (entries: () => readonly SidebarAgent[]) => (
    <Each of={entries()} key={(agent) => agent.name}>
      {(agent) => (
        <AgentRow
          testID={part(`agent-${agent().name}`)} agent={agent()} selected={props.selectedAgentName === agent().name}
          onSelect={() => select(agent().name)}
          rename={agent().builtIn ? undefined : () => { newName.set(agent().name); renameAgent.set(agent()); }}
          duplicate={() => void duplicate(agent())}
          disable={canDisable(agent()) ? () => void toggle(agent().name, true) : undefined}
          remove={agent().builtIn ? undefined : () => deleteAgent.set(agent())}
          menuOpen={menu() === agent().name} setMenu={(open) => menu.set(open ? agent().name : null)}
          hasFinePointer={props.hasFinePointer ?? true}
        />
      )}
    </Each>
  );

  return (
    <View testID={props.testID} class="h-full flex-col bg-background">
      <View testID={part("header")} class="border-b border-border px-3 pt-4 pb-3">
        <Text role="header" class={`${SETTINGS_SECTION_TITLE_CLASS} mb-3`}>{t("settings.agents.sidebar.title")}</Text>
        <SettingsProjectSelector {...props.projectSelector} className="mb-3" />
        <View class="flex-row items-center justify-between gap-2">
          <Text class={`${META} text-muted-foreground`}>{t("settings.agents.sidebar.total", { count: manageable().length })}</Text>
          <Button testID={part("create")} size="sm" variant="ghost" class="-my-1 h-7 w-7 px-0 text-muted-foreground" onPress={create}><Icon name="add" class="size-3.5" /></Button>
        </View>
        <If when={manageable().length > 0}><SettingsSidebarSearch testID={part("search")} value={query()} onChange={props.onQueryChange ?? localQuery.set} /></If>
      </View>
      <ScrollableOverlay outerClass="flex-1 min-h-0" class="px-3 py-2" contentClass="gap-1" disableHorizontal>
        <If when={manageable().length === 0}><View testID={part("empty")} class="items-center px-4 py-12 text-muted-foreground">
          <Icon name="robot-2" class="mb-3 size-10 opacity-50" />
          <Text class={`${LABEL} text-center font-medium`}>{t("settings.agents.sidebar.empty.title")}</Text>
          <Text class={`${META} mt-1 text-center opacity-75`}>{t("settings.agents.sidebar.empty.description")}</Text>
        </View></If>
        <If when={manageable().length > 0 && shown().length === 0}><SettingsSidebarNoMatches query={query()} /></If>
        <If when={shown().length > 0}>
          <If when={builtIn().length > 0}><Text class={`${GROUP} pt-2`}>{t("settings.agents.sidebar.section.builtIn")}</Text>{rows(builtIn)}</If>
          <If when={custom().length > 0}>
            <Text class={GROUP}>{t("settings.agents.sidebar.section.custom")}</Text>
            <Each of={groups()} key={(group) => group.name}>
              {(group) => <SidebarGroup label={group().name} count={group().entries.length} storageKey="agents">{rows(() => group().entries)}</SidebarGroup>}
            </Each>
            {rows(ungrouped)}
          </If>
        </If>
        <If when={shownDisabled().length > 0}>
          <Text class={GROUP}>{t("settings.agents.sidebar.section.disabled")}</Text>
          <Each of={shownDisabled()} key={(agent) => agent.name}>{(agent) => <View testID={part(`disabled-${agent().name}`)} class="flex-row items-center gap-2 rounded-md px-1.5 py-1">
            <View class="min-w-0 flex-1">
              <Text class={`${LABEL} truncate text-muted-foreground`}>{agent().name}</Text>
              {agent().description ? <Text class="truncate text-[12px] leading-tight text-muted-foreground max-[1025px]:pointer-coarse:text-[16px]">{agent().description}</Text> : null}
            </View>
            <Button testID={part(`enable-${agent().name}`)} size="xs" variant="outline" disabled={pendingToggle() === agent().name} accessibilityLabel={t("settings.agents.sidebar.actions.enableAria", { name: agent().name })} onPress={() => void toggle(agent().name, false)}><Text>{t("settings.agents.sidebar.actions.enable")}</Text></Button>
          </View>}</Each>
        </If>
      </ScrollableOverlay>
      <Dialog open={deleteAgent() !== null} onOpenChange={(open) => { if (!open && !deleting()) deleteAgent.set(null); }}>
        <DialogContent testID={part("delete-dialog")} class="max-w-md" closeOnEscape={!deleting()} closeOnBackdropPress={!deleting()}>
          <DialogHeader><DialogTitle>{t("settings.agents.sidebar.dialog.deleteTitle")}</DialogTitle><DialogDescription>{t("settings.agents.sidebar.dialog.deleteDescription", { name: deleteAgent()?.name ?? "" })}</DialogDescription></DialogHeader>
          <DialogFooter>
            <Button size="sm" variant="ghost" disabled={deleting()} onPress={() => deleteAgent.set(null)}><Text>{t("settings.common.actions.cancel")}</Text></Button>
            <Button testID={part("delete-confirm")} size="sm" disabled={deleting()} onPress={() => void remove()}><Text>{t("settings.common.actions.delete")}</Text></Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={renameAgent() !== null} onOpenChange={(open) => { if (!open) renameAgent.set(null); }}>
        <DialogContent testID={part("rename-dialog")}>
          <DialogHeader><DialogTitle>{t("settings.agents.sidebar.renameDialog.title")}</DialogTitle><DialogDescription>{t("settings.agents.sidebar.renameDialog.description", { name: renameAgent()?.name ?? "" })}</DialogDescription></DialogHeader>
          <Input testID={part("rename-input")} value={newName()} onChange={newName.set} placeholder={t("settings.agents.sidebar.renameDialog.placeholder")} onSubmit={() => void rename()} />
          <DialogFooter>
            <Button size="sm" variant="ghost" onPress={() => renameAgent.set(null)}><Text>{t("settings.common.actions.cancel")}</Text></Button>
            <Button testID={part("rename-confirm")} size="sm" onPress={() => void rename()}><Text>{t("settings.common.actions.rename")}</Text></Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </View>
  );
}
