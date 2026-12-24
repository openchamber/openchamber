import { colorScheme, effect, signal, Text, View } from "nsh";
import type { JSX } from "nsh";
import { Popover } from "nsh/base";
import type { CommandRef } from "nsh/base";

import type { ProjectEntry, TrackerContainer } from "@/lib/api/types";
import { repositoryLabel } from "@/lib/nestedRepositories";
import { rankByQuery } from "@/lib/search/fuzzySearch";
import { trackerContainerRows } from "@/lib/trackers/containerTree";
import { trackerPresentation } from "@/lib/trackers/presentation";
import type { TrackerAccount } from "@/lib/trackers/types";
import { getDefaultTheme } from "@/lib/theme/themes";
import type { Theme } from "@/types/theme";

import { t, translate } from "../lib/i18n";
import { Button } from "./button";
import { Command } from "./command";
import {
  DropdownMenu,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DROPDOWN_MENU_POPUP_CLASS,
  DROPDOWN_MENU_POPUP_ENDING_CLASS,
  DROPDOWN_MENU_POPUP_STARTING_CLASS,
} from "./dropdown-menu/dropdown-menu";
import { ProjectLabel, ProjectPickerSheet } from "./draft-target-selectors";
import { Icon } from "./icon";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { MobileSheetRow, MobileSheetSearch } from "./mobile-sheet-list/mobile-sheet-list";
import { toast } from "./toast";

type PickerSize = "toolbar" | "inline";
type Item = { id: string; label: string };

const triggerClass = (size: PickerSize) => `min-w-0 self-start justify-start gap-1 ${
  size === "toolbar" ? "max-w-[256px] px-2 font-medium" : "max-w-[224px] px-1.5! text-[12.5px] leading-[18px]"
}`;

function PickerTrigger(props: {
  name: string; size: PickerSize; open?: boolean; disabled?: boolean;
  onPress?: () => void; children: JSX.Element; testID?: string;
}) {
  return (
    <Button
      testID={props.testID}
      variant="ghost"
      size="sm"
      accessibilityLabel={props.name}
      disabled={props.disabled}
      class={`${triggerClass(props.size)}${props.open ? " bg-interactive-hover" : ""}`}
      onPress={props.onPress}
    >
      <View class="min-w-0 shrink flex-row items-center gap-1.5">
        {props.children}
        <Icon name="arrow-down-s" class="size-4 opacity-50" />
      </View>
    </Button>
  );
}

function SearchPicker(props: {
  items: (query: string) => Item[];
  queryLabel: string;
  emptyLabel: string;
  selected: string;
  label: string;
  size: PickerSize;
  trigger: JSX.Element;
  renderItem: (item: Item) => JSX.Element;
  select: (id: string) => void;
  testID?: string;
}) {
  const open = signal(false);
  const query = signal("");
  const active = signal<string | null>(null);
  let input: CommandRef | undefined;
  const items = () => props.items(query());
  const change = (next: boolean) => {
    query.set("");
    active.set(next ? props.selected : null);
    open.set(next);
  };
  const highlight = () => {
    const list = items();
    const selected = active();
    const candidate = list.find(({ id }) => id === selected) ?? list[0];
    if (candidate) input?.highlight(candidate.id);
  };
  effect(() => { if (open()) highlight(); });
  return (
    <Popover
      open={open()}
      onOpenChange={({ open: next }) => change(next)}
      onOpen={highlight}
      align="start"
      placement="bottom"
      offset={4}
      margin={16}
      popupClass={`${DROPDOWN_MENU_POPUP_CLASS} w-72 p-0`}
      popupStartingClass={DROPDOWN_MENU_POPUP_STARTING_CLASS}
      popupEndingClass={DROPDOWN_MENU_POPUP_ENDING_CLASS}
      trigger={<PickerTrigger testID={props.testID} name={props.label} size={props.size} open={open()}>{props.trigger}</PickerTrigger>}
    >
      <View
        testID={props.testID ? `${props.testID}-popup` : undefined}
        role="dialog"
        accessibilityLabel={props.label}
        style={{ height: items().length === 0 ? 100 : 36 + Math.min(items().length, 9) * 32 }}
      >
        <Command
          ref={(ref) => { input = ref; highlight(); }}
          testID={props.testID}
          items={items()}
          placeholder={props.queryLabel}
          accessibilityLabel={props.queryLabel}
          empty={props.emptyLabel}
          autoFocus
          shouldFilter={false}
          query={query()}
          onQueryChange={(value) => {
            query.set(value);
            active.set(props.items(value)[0]?.id ?? null);
          }}
          onHighlightChange={(id) => active.set(id)}
          onCancel={() => change(false)}
          onSelect={(id) => {
            props.select(id);
            change(false);
          }}
          renderItem={(item) => (
            <>
              <View class="min-w-0 flex-1">{props.renderItem(item)}</View>
              {item.id === props.selected ? <Icon name="check" class="size-4 text-muted-foreground" /> : null}
            </>
          )}
        />
      </View>
    </Popover>
  );
}

type ProjectProps = {
  projects: readonly ProjectEntry[];
  selected: ProjectEntry;
  onSelect: (projectId: string) => void;
  ariaLabel: string;
  size: PickerSize;
  sheet?: boolean;
  theme?: Theme;
  orderedProjects?: readonly ProjectEntry[];
  projectName?: (project: ProjectEntry) => string;
  testID?: string;
};

export function SourceBoardProjectPicker(props: ProjectProps) {
  const open = signal(false);
  const projects = () => props.orderedProjects ?? props.projects;
  const name = (project: ProjectEntry) => props.projectName?.(project) ?? (project.label?.trim() || project.path);
  const theme = () => props.theme ?? getDefaultTheme(colorScheme() === "dark");
  const projectLabel = (project: ProjectEntry) => <ProjectLabel project={project} theme={theme()} glyphClass="size-4 shrink-0" />;
  const search = () => t("chat.chatInput.draftPicker.searchProjects");
  return () => props.sheet ? (
    <>
      <PickerTrigger testID={props.testID} name={props.ariaLabel} size={props.size} onPress={() => open.set(true)}>
        {projectLabel(props.selected)}
      </PickerTrigger>
      <ProjectPickerSheet
        testID={props.testID}
        open={open()}
        onClose={() => open.set(false)}
        projects={projects()}
        selectedProjectId={props.selected.id}
        onSelectProject={(id: string) => {
          props.onSelect(id);
          open.set(false);
        }}
        theme={theme()}
        title={props.ariaLabel}
        searchPlaceholder={search()}
      />
    </>
  ) : (
    <SearchPicker
      testID={props.testID}
      label={props.ariaLabel}
      queryLabel={search()}
      emptyLabel={t("chat.chatInput.draftPicker.noProjectsFound")}
      size={props.size}
      selected={props.selected.id}
      items={(query) => (query ? rankByQuery([...projects()], query, (project) => [name(project), project.path]) : projects())
        .map((project) => ({ id: project.id, label: name(project) }))}
      trigger={projectLabel(props.selected)}
      renderItem={(item) => {
        const project = projects().find(({ id }) => id === item.id);
        return project ? projectLabel(project) : null;
      }}
      select={props.onSelect}
    />
  );
}

type RepositoryEntry = Item & { repository: string | null };
type RepositoryProps = {
  repositories: readonly string[];
  selected: string | null;
  root: string;
  allAvailable: boolean;
  onSelect: (repository: string | null) => void;
  sheet?: boolean;
  testID?: string;
};

const repositoryId = (repository: string | null) => repository === null ? "all" : `repository:${repository}`;

export function SourceBoardRepositoryPicker(props: RepositoryProps) {
  const open = signal(false);
  const query = signal("");
  const close = () => {
    open.set(false);
    query.set("");
  };
  const label = () => t("sourceBoard.repository.label");
  const search = () => t("sourceBoard.repository.search");
  const empty = () => t("sourceBoard.repository.noneFound");
  const all = () => t("sourceBoard.repository.all");
  const repoLabel = (repository: string) => repositoryLabel(repository, props.root);
  const entries = (value: string): RepositoryEntry[] => {
    const found = value ? rankByQuery([...props.repositories], value, (repository) => [repoLabel(repository)]) : props.repositories;
    const rows = found.map((repository) => ({ id: repositoryId(repository), repository, label: repoLabel(repository) }));
    return props.allAvailable && !value ? [{ id: "all", repository: null, label: all() }, ...rows] : rows;
  };
  const trigger = () => (
    <>
      <Icon name="folder-3" class="size-3.5 text-muted-foreground" />
      <Text class="min-w-0 shrink truncate">{props.selected === null ? all() : repoLabel(props.selected)}</Text>
    </>
  );
  return () => props.sheet ? (
    <>
      <PickerTrigger testID={props.testID} name={label()} size="toolbar" onPress={() => open.set(true)}>{trigger()}</PickerTrigger>
      <MobileOverlayPanel
        testID={props.testID ? `${props.testID}-popup` : undefined}
        open={open()}
        title={label()}
        onClose={close}
        subheader={<MobileSheetSearch value={query()} onChange={(value) => query.set(value)} placeholder={search()} />}
      >
        {entries(query()).length === 0 ? (
          <Text testID={props.testID ? `${props.testID}-empty` : undefined} accessibilityLiveRegion="polite" class="px-3 py-6 text-center text-[12.5px] leading-[18px] text-muted-foreground">{empty()}</Text>
        ) : entries(query()).map((entry) => (
          <MobileSheetRow
            testID={props.testID ? `${props.testID}-${entry.id}` : undefined}
            label={entry.label}
            selected={entry.id === repositoryId(props.selected)}
            onPress={() => {
              props.onSelect(entry.repository);
              close();
            }}
          />
        ))}
      </MobileOverlayPanel>
    </>
  ) : (
    <SearchPicker
      testID={props.testID}
      label={label()}
      queryLabel={search()}
      emptyLabel={empty()}
      size="toolbar"
      selected={repositoryId(props.selected)}
      items={entries}
      trigger={trigger()}
      renderItem={(item) => <Text class="min-w-0 truncate">{item.label}</Text>}
      select={(id) => {
        const entry = entries("").find((row) => row.id === id);
        if (entry) props.onSelect(entry.repository);
      }}
    />
  );
}

const ALL_CONTAINERS = "__all__";
const NO_ACCOUNTS: readonly TrackerAccount[] = [];

type ContainerProps = {
  provider: string;
  containers: readonly TrackerContainer[];
  selectedContainerId: string | null;
  onSelectContainer: (containerId: string | null) => void;
  onAccountSwitched: () => void;
  projectMapping?: boolean;
  multipleAccounts?: boolean;
  connectedAccounts?: readonly TrackerAccount[];
  activateAccount?: (provider: string, id: string) => Promise<void>;
  testID?: string;
};

export function SourceBoardContainerPicker(props: ContainerProps) {
  const switching = signal(false);
  const open = signal(false);
  const presentation = () => trackerPresentation(props.provider);
  const accounts = () => props.connectedAccounts ?? NO_ACCOUNTS;
  const current = () => accounts().find((account) => account.current);
  const canSwitch = () => Boolean(props.multipleAccounts && props.activateAccount && accounts().length > 1 && current());
  const accountLabel = (account: TrackerAccount) => {
    const name = account.name?.trim() || account.id;
    const sites = new Set(accounts().flatMap(({ instance }) => instance ? [instance] : []));
    if (sites.size < 2 || !account.instance) return name;
    return `${name} · ${URL.canParse(account.instance) ? new URL(account.instance).host : account.instance}`;
  };
  const selectAccount = async (id: string) => {
    if (!current() || current()?.id === id || switching() || !props.activateAccount) return;
    const { onAccountSwitched } = props;
    const { copy } = presentation();
    switching.set(true);
    try {
      await props.activateAccount(props.provider, id);
      onAccountSwitched();
      toast.success(translate(copy.accountSwitched));
    } catch (error) {
      toast.error(translate(copy.accountSwitchFailed), { description: error instanceof Error ? error.message : String(error) });
    } finally {
      switching.set(false);
    }
  };
  return () => {
    if (!props.projectMapping && !canSwitch()) return null;
    const { icon, copy } = presentation();
    const account = current();
    const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
    return (
      <DropdownMenu
        testID={id("popup")}
        contentClass="w-64"
        open={open()}
        onOpenChange={(next) => open.set(next)}
        trigger={
          <PickerTrigger testID={props.testID} name={translate(copy.containerLabel)} size="toolbar" open={open()} disabled={switching()}>
            <Icon name={icon === "linear" ? "linear" : "record-circle"} class="size-3.5" />
            {canSwitch() && account ? <Text class="min-w-0 shrink truncate text-muted-foreground">{`${accountLabel(account)} /`}</Text> : null}
            <Text class="min-w-0 shrink truncate">{props.containers.find(({ id }) => id === props.selectedContainerId)?.name ?? translate(copy.containerAll)}</Text>
          </PickerTrigger>
        }
      >
        <DropdownMenuLabel label={translate(copy.containerLabel)} />
        <DropdownMenuRadioGroup value={props.selectedContainerId ?? ALL_CONTAINERS} onValueChange={(value) => props.onSelectContainer(value === ALL_CONTAINERS ? null : value)}>
          <DropdownMenuRadioItem testID={id("all")} value={ALL_CONTAINERS} label={translate(copy.containerAll)} />
          {trackerContainerRows(props.containers).map(({ container, depth }) => (
            <View style={depth ? { paddingStart: depth * 12 } : undefined}>
              <DropdownMenuRadioItem value={container.id} label={container.name} testID={id(container.id)} />
            </View>
          ))}
        </DropdownMenuRadioGroup>
        {canSwitch() && account ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel label={translate(copy.accountLabel)} />
            <DropdownMenuRadioGroup value={account.id} onValueChange={(value) => void selectAccount(value)}>
              {accounts().map((entry) => <DropdownMenuRadioItem value={entry.id} label={accountLabel(entry)} testID={id(`account-${entry.id}`)} />)}
            </DropdownMenuRadioGroup>
          </>
        ) : null}
      </DropdownMenu>
    );
  };
}
