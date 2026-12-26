import { effect, signal, Text, untracked, View, windowSize } from "nsh";

import type { ProjectActionsRunner } from "@/components/layout/useProjectActionsRunner";
import type { OpenChamberProjectAction } from "@/lib/openchamberConfig";
import { AUTO_DISCOVER_ACTION_ID, resolveProjectActionIconName } from "@/lib/projectActions";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Command } from "./command";
import type { CommandListItem } from "./command";
import type { CommandRef } from "nsh/base";
import { Dialog, DialogContent } from "./dialog/dialog";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { icons } from "./icons";
import { ProjectActionAgentBadge, ProjectActionRunIndicator } from "./project-action-run-indicator";

export type ProjectActionsDialogProps = {
  runner?: ProjectActionsRunner | null;
  runStartedByAgentByActionId?: Readonly<Record<string, boolean>>;
  testID?: string;
};

const CONFIGURE_ITEM_VALUE = "__configure_project_actions__";
const ACTIONS_GROUP = "actions";
const CONFIGURE_GROUP = "configure";

const isIconName = (name: string): name is IconName => Object.hasOwn(icons, name);

export function ProjectActionsDialog(props: ProjectActionsDialogProps) {
  const open = select(useUIStore, (state) => state.isProjectActionsDialogOpen);
  const setOpen = (next: boolean) => useUIStore.getState().setProjectActionsDialogOpen(next);
  const commandRef = signal<CommandRef | undefined>(undefined);
  const id = props.testID;

  effect(() => {
    const observe = props.runner?.observe;
    if (!open() || !observe) return;
    return untracked(() => observe());
  });

  effect(() => {
    const ref = commandRef();
    if (!open() || !ref) return;
    const shownId = untracked(() => props.runner?.shown?.id);
    if (shownId) ref.highlight(shownId);
  });

  const actOn = (action: OpenChamberProjectAction) => {
    const runner = props.runner;
    if (!runner) return;
    setOpen(false);
    runner.select(action);
    runner.toggle(action);
  };

  const configure = () => {
    setOpen(false);
    props.runner?.openSettings();
  };

  const items = (): CommandListItem[] => {
    const runner = props.runner;
    if (!runner?.available) return [];
    return [
      ...runner.actions.map((entry) => {
        const run = runner.runOf(entry);
        return {
          id: entry.id,
          label: run
            ? t("projectActions.actions.stopNamedAria", { name: entry.name })
            : entry.id === AUTO_DISCOVER_ACTION_ID
              ? entry.name
              : t("projectActions.actions.runNamedAria", { name: entry.name }),
          keywords: [entry.name],
          group: ACTIONS_GROUP,
          disabled: run?.status === "stopping",
        };
      }),
      { id: CONFIGURE_ITEM_VALUE, label: t("projectActions.dialog.configure"), keywords: [t("projectActions.dialog.configure")], group: CONFIGURE_GROUP },
    ];
  };

  const renderItem = (item: CommandListItem) => {
    const runner = props.runner;
    if (item.id === CONFIGURE_ITEM_VALUE || !runner) {
      return (
        <>
          <Icon name="settings-3" class="size-4 text-muted-foreground" />
          <Text class="truncate">{t("projectActions.dialog.configure")}</Text>
        </>
      );
    }
    const entry = runner.actions.find((action) => action.id === item.id);
    if (!entry) return <Text>{item.label}</Text>;
    const run = runner.runOf(entry);
    const iconName = resolveProjectActionIconName(entry);
    return (
      <>
        {isIconName(iconName) ? <Icon name={iconName} class="size-4 text-muted-foreground" /> : null}
        <Text class="min-w-0 truncate">{entry.name}</Text>
        {entry.source === "shared" ? (
          <Text class="shrink-0 rounded px-1 pb-px text-[12px] leading-none text-muted-foreground bg-surface-subtle">
            {t("projectActions.menu.sharedBadge")}
          </Text>
        ) : null}
        <ProjectActionAgentBadge run={run} startedByAgent={props.runStartedByAgentByActionId?.[entry.id]} />
        <ProjectActionRunIndicator run={run} showIdle className={run ? "ms-auto" : "ms-auto text-muted-foreground"} />
      </>
    );
  };

  return () => (
    <Dialog open={open()} onOpenChange={setOpen}>
      <DialogContent
        testID={id}
        class="gap-0 overflow-hidden p-0 max-w-[480px]"
        heldToTop
        layerStyle={{ paddingTop: windowSize().height * 0.12 }}
        showCloseButton={false}
        accessibilityLabel={t("projectActions.dialog.title")}
        accessibilityDescription={t("projectActions.dialog.description")}
      >
        <View class="flex-col">
          <Command
            testID={id ? `${id}-command` : undefined}
            ref={(ref) => commandRef.set(ref)}
            loop
            autoFocus
            fitContent
            items={items()}
            listClass={`relative -top-1 max-h-[${Math.min(600, windowSize().height - 160)}px] ps-2 pe-3.5`}
            groupClass="py-1"
            separator={false}
            renderGroup={() => null}
            placeholder={t("projectActions.dialog.placeholder")}
            empty={props.runner?.available ? t("projectActions.dialog.empty") : t("projectActions.dialog.noProject")}
            emptyClass={props.runner?.available ? undefined : "px-4 text-[12.5px] leading-[18px] text-muted-foreground"}
            onSelect={(itemId) => {
              if (itemId === CONFIGURE_ITEM_VALUE) {
                configure();
                return;
              }
              const entry = props.runner?.actions.find((action) => action.id === itemId);
              if (entry) actOn(entry);
            }}
            onCancel={() => setOpen(false)}
            renderItem={renderItem}
          />
          <View
            testID={id ? `${id}-footer` : undefined}
            accessibilityElementsHidden
            class="flex-row items-center gap-4 border-t border-border px-3 py-1.5 text-[12px] leading-[17px] text-muted-foreground"
          >
            <Text>{`↑↓ ${t("commandPalette.footer.navigate")}`}</Text>
            <Text>{`↵ ${t("projectActions.dialog.footer.toggle")}`}</Text>
            <Text>{`esc ${t("commandPalette.footer.close")}`}</Text>
          </View>
        </View>
      </DialogContent>
    </Dialog>
  );
}
