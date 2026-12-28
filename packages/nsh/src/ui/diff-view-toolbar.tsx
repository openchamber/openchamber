import { context, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import type { DiffViewMode } from "@/components/chat/message/types";

import { t } from "../lib/i18n";
import { ToolbarButton } from "./action-toolbar/action-toolbar";
import { ContextPanelHeaderToolbar, useInContextPanelHeader } from "./context-panel-header-slot";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { Tooltip } from "./tooltip";

export type DiffViewToolbarProps = {
  children: JSX.Element;
  hasFiles: boolean;
  isMobileLayout: boolean;
  diffFileListMode?: "flat" | "tree";
  setDiffFileListMode?: (mode: "flat" | "tree") => void;
  diffWrapLines: boolean;
  setDiffWrapLines: (wrap: boolean) => void;
  diffWrapLinesStore: boolean;
  diffHideWhitespace: boolean;
  setDiffHideWhitespace: (hide: boolean) => void;
  currentLayoutForAllFiles: "inline" | "side-by-side" | null;
  handleHeaderLayoutChange: (mode: DiffViewMode) => void;
  showWalkthroughButton: boolean;
  openWalkthrough: () => void;
  inPanelHeader?: boolean;
  walkthroughMoved?: boolean;
  defaultMenuOpen?: boolean;
  testID?: string;
};

function Option(props: {
  id?: string;
  labelKey: "walkthrough.action.open" | "diffView.actions.wrapLines" | "diffView.actions.hideWhitespace" | "diffView.layout.sideBySide";
  icon: IconName;
  selected?: boolean;
  onSelect: () => void;
}) {
  return (
    <DropdownMenuItem testID={props.id} accessibilityLabel={t(props.labelKey)} onSelect={props.onSelect}>
      <Icon name={props.icon} class="size-4 text-muted-foreground" />
      <Text class="min-w-0 shrink truncate text-[13.5px] leading-[20px] text-foreground">{t(props.labelKey)}</Text>
      {props.selected ? (
        <Icon name="check" testID={props.id && `${props.id}-check`} class="ms-auto size-4 text-foreground" />
      ) : null}
    </DropdownMenuItem>
  );
}

export type DiffToolbarFit = { compactWalkthrough: boolean; compact: boolean; walkthroughInMenu: boolean };

const FIT_STEPS = 3;
const DiffToolbarFitContext = context<() => DiffToolbarFit>(() => ({ compactWalkthrough: false, compact: false, walkthroughInMenu: false }));

export function useDiffToolbarFit(): () => DiffToolbarFit {
  return DiffToolbarFitContext();
}

export function DiffViewToolbar(props: DiffViewToolbarProps) {
  const inContextPanelHeader = useInContextPanelHeader();
  const inPanelHeader = () => props.inPanelHeader ?? inContextPanelHeader();
  const step = signal(0);
  let available = 0;
  const fitAvailable = (width: number) => {
    const grew = width > available + 1;
    available = width;
    if (grew) step.set(0);
  };
  const fitContent = (width: number) => {
    if (width > available + 1 && untracked(step) < FIT_STEPS) step.update((current) => current + 1);
  };
  const fit = (): DiffToolbarFit => ({ compactWalkthrough: step() >= 1, compact: step() >= 2, walkthroughInMenu: step() >= 3 });
  const walkthroughMoved = () => props.walkthroughMoved ?? fit().walkthroughInMenu;
  const walkthroughInMenu = signal(props.defaultMenuOpen === true && props.walkthroughMoved === true);
  const id = (part: string) => props.testID && `${props.testID}-${part}`;
  const sideBySide = () => props.currentLayoutForAllFiles === "side-by-side";
  const optionsLabel = () => t("diffView.actions.viewOptions");

  return (
    <ContextPanelHeaderToolbar>
      <View
        testID={props.testID}
        onLayout={(event) => fitAvailable(event.bounds.size.width)}
        class={`min-w-0 flex-row overflow-hidden ${inPanelHeader() ? "flex-1" : "w-full bg-background"}`}
      >
      <View
        onLayout={(event) => fitContent(event.bounds.size.width)}
        class={`grow shrink-0 flex-row items-center gap-2 ${inPanelHeader() ? "py-1 pe-1" : "px-3 py-2"}`}
      >
        <DiffToolbarFitContext.Provider value={fit}>{props.children}</DiffToolbarFitContext.Provider>
        {props.hasFiles ? (
          <Tooltip class="whitespace-nowrap" triggerClass="h-[1.5625rem] shrink-0" side="bottom" sideOffset={6}
            testID={id("tooltip")} content={<Text>{optionsLabel()}</Text>}
          >
            <DropdownMenu
              align="end"
              contentClass="min-w-56"
              testID={id("menu")}
              defaultOpen={props.defaultMenuOpen}
              onOpenChange={(open) => {
                if (open) walkthroughInMenu.set(walkthroughMoved());
              }}
              trigger={<ToolbarButton id={id("trigger") ?? "diff-view-toolbar-trigger"} label={optionsLabel()} icon="equalizer-2" />}
            >
              {walkthroughInMenu() && props.showWalkthroughButton ? (
                <Option id={id("walkthrough")} labelKey="walkthrough.action.open" icon="route" onSelect={() => props.openWalkthrough()} />
              ) : null}
              <Option id={id("wrap")} labelKey="diffView.actions.wrapLines" icon="text-wrap"
                selected={props.diffWrapLines} onSelect={() => props.setDiffWrapLines(!props.diffWrapLinesStore)}
              />
              <Option id={id("whitespace")} labelKey="diffView.actions.hideWhitespace" icon="space"
                selected={props.diffHideWhitespace} onSelect={() => props.setDiffHideWhitespace(!props.diffHideWhitespace)}
              />
              {props.currentLayoutForAllFiles ? (
                <Option id={id("layout")} labelKey="diffView.layout.sideBySide" icon="layout-column"
                  selected={sideBySide()} onSelect={() => props.handleHeaderLayoutChange(sideBySide() ? "unified" : "side-by-side")}
                />
              ) : null}
            </DropdownMenu>
          </Tooltip>
        ) : null}
      </View>
      </View>
    </ContextPanelHeaderToolbar>
  );
}
