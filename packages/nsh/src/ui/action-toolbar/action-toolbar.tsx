import { computed, signal, Text, View } from "nsh";
import type { JSX, ViewRef } from "nsh";
import { Button } from "../button";
import { DropdownMenu, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, META_TEXT } from "../dropdown-menu/dropdown-menu";
import { FOCUS_FILL } from "../focus";
import { Icon } from "../icon";
import type { IconName } from "../icon";
import { Tooltip } from "../tooltip";

export type ToolbarAction = {
  id: string;
  label: string;
  icon: IconName;
  onSelect?: () => void;
  onMenuSelect?: () => void;
  pressed?: boolean;
  disabled?: boolean;
  done?: boolean;
  iconClass?: string;
  menu?: () => JSX.Element;
  pinned?: boolean;
  shortcut?: string;
  destructive?: boolean;
  /** A hint on the button itself, for a toolbar button that is a menu trigger (React's tooltip on the trigger's button). */
  tooltip?: JSX.Element;
  buttonRef?: (node: ViewRef | null) => void;
};

export type ToolbarGroup = readonly (ToolbarAction | null | false | undefined)[];
const actions = (group: ToolbarGroup) => group.filter((item): item is ToolbarAction => !!item);

export function ToolbarButton(props: ToolbarAction) {
  return <Button ref={(node) => props.buttonRef?.(node)} size="xs" variant="ghost" accessibilityLabel={props.label} pressed={props.pressed} disabled={props.disabled}
    testID={props.id} onPress={props.onSelect} tooltip={props.tooltip}
    class={`w-6 px-0 ${props.pressed ? "bg-interactive-selection text-interactive-selection-foreground hover:bg-interactive-selection" : `text-muted-foreground hover:bg-transparent hover:text-foreground focus-visible:text-foreground ${FOCUS_FILL}`}`}>
    <Icon name={props.done ? "check" : props.icon} class={`size-3.5 ${props.done ? "text-status-success" : props.iconClass ?? ""}`} />
  </Button>;
}

export function TooltipLabelWithShortcut(props: { label: string; shortcut?: string }) {
  return <View class="flex-row items-center gap-2"><Text>{props.label}</Text>
    {props.shortcut ? <Text class="text-muted-foreground">{props.shortcut}</Text> : null}
  </View>;
}

export function ToolbarTooltipButton(props: ToolbarAction) {
  return <Tooltip side="bottom" sideOffset={6} content={<TooltipLabelWithShortcut label={props.label} shortcut={props.shortcut} />}>
    <ToolbarButton {...props} />
  </Tooltip>;
}

function MenuAction(props: { action: ToolbarAction }) {
  const a = props.action;
  const iconClass = () => a.iconClass?.includes("text-") ? a.iconClass : `text-muted-foreground ${a.iconClass ?? ""}`;
  const face = () => (
    <>
      <Icon name={a.icon} class={`size-4 ${a.destructive ? "text-destructive" : iconClass()}`} />
      <Text class={`min-w-0 shrink truncate ${a.destructive ? "" : "text-foreground"}`}>{a.label}</Text>
    </>
  );
  if (a.menu) return <DropdownMenuSub label={a.label} disabled={a.disabled} contentClass="w-56" face={face()}>{a.menu()}</DropdownMenuSub>;
  return <DropdownMenuItem accessibilityLabel={a.label} disabled={a.disabled} onSelect={a.onMenuSelect ?? a.onSelect}
    variant={a.destructive ? "destructive" : "default"}>
    {face()}
    {a.shortcut ? <Text class={`ms-auto shrink-0 ps-3 ${META_TEXT} text-muted-foreground`}>{a.shortcut}</Text> : null}
    {a.pressed ? <Icon name="check" class={`size-4 text-foreground ${a.shortcut ? "" : "ms-auto"}`} /> : null}
  </DropdownMenuItem>;
}

const groupWidth = (count: number) => count > 0 ? count * 24 + (count - 1) * 2 : 0;

function fitGroups(groups: ToolbarAction[][], room: number, slots: number[], trailing: number, alwaysMore: boolean) {
  const folded = new Set<string>();
  const fits = () => {
    const buttons = [
      ...groups.map(group => groupWidth(group.filter(a => !folded.has(a.id)).length)),
      groupWidth(trailing + Number(alwaysMore || folded.size > 0)),
    ].filter(size => size > 0);
    const sizes = [...slots, ...buttons];
    return sizes.reduce((sum, size) => sum + size, 0) + Math.max(0, sizes.length - 1) * 10 <= room + 1;
  };
  for (const action of [...groups.flat()].reverse()) {
    if (fits()) break;
    if (!action.pinned) folded.add(action.id);
  }
  return folded;
}

export function ActionToolbar(props: {
  groups: readonly ToolbarGroup[]; trailing?: ToolbarGroup; menuOnly?: ToolbarGroup; moreLabel: string;
  start?: JSX.Element; inline?: JSX.Element; inlineOpen?: boolean; status?: JSX.Element; fold?: boolean;
  onMenuOpenChange?: (open: boolean) => void; class?: string;
}) {
  const width = signal(Infinity);
  const statusWidth = signal(0);
  const inlineWidth = signal(0);
  const start = computed(() => props.start);
  const status = computed(() => props.status);
  const inline = computed(() => props.inline);
  const inlineOpen = () => props.inlineOpen ?? true;
  const groups = computed(() => props.groups.map(actions).filter(group => group.length));
  const trailing = computed(() => actions(props.trailing ?? []));
  const only = computed(() => actions(props.menuOnly ?? []));
  const folded = computed(() => props.fold ? fitGroups(groups(), width(), [
    ...(start() !== undefined ? [0] : []),
    ...(status() ? [statusWidth()] : []),
    ...(inline() && inlineOpen() && inlineWidth() > 0 ? [inlineWidth()] : []),
  ], trailing().length, only().length > 0) : new Set<string>());
  const compact = computed(() => groups().flat().filter(a => folded().has(a.id)));
  const more = computed(() => compact().length > 0 || only().length > 0);
  const hasEnd = computed(() => more() || trailing().length > 0);
  const button = (a: ToolbarAction) => a.menu ? <Tooltip side="bottom" sideOffset={6} content={<TooltipLabelWithShortcut label={a.label} shortcut={a.shortcut} />}>
    <DropdownMenu align="end" contentClass="w-56"
      onOpenChange={props.onMenuOpenChange} trigger={<ToolbarButton {...a} onSelect={undefined} />}>{a.menu()}</DropdownMenu>
  </Tooltip>
    : <ToolbarTooltipButton {...a} />;
  return <View class={`min-w-0 flex-row items-center gap-2.5 ${props.class ?? ""}`}
    onLayout={e => width.set(e.bounds.size.width)}>
    {start() !== undefined ? <View class="min-w-0 flex-1 flex-row items-center">{start()}</View> : null}
    {status() ? <View class="shrink-0 flex-row items-center" onLayout={e => statusWidth.set(e.bounds.size.width)}>{status()}</View> : null}
    {inline() ? <View class={inlineOpen() ? "shrink-0 flex-row items-center" : "hidden"} onLayout={e => inlineWidth.set(e.bounds.size.width)}>{inline()}</View> : null}
    {groups().map(group => group.filter(a => !folded().has(a.id))).filter(group => group.length).map(group => (
      <View class="shrink-0 flex-row items-center gap-0.5">{group.map(button)}</View>
    ))}
    {hasEnd() ? <View class="shrink-0 flex-row items-center gap-0.5">
      {more() ? <Tooltip side="bottom" sideOffset={6} content={props.moreLabel}>
        <DropdownMenu align="end" contentClass="min-w-56 max-w-80" onOpenChange={props.onMenuOpenChange}
        trigger={<ToolbarButton id="toolbar-more" label={props.moreLabel} icon="more" />}>
        {compact().map(a => <MenuAction action={a} />)}
        {compact().length && only().length ? <DropdownMenuSeparator /> : null}
        {only().map(a => <MenuAction action={a} />)}
        </DropdownMenu>
      </Tooltip> : null}
      {trailing().map(button)}
    </View> : null}
  </View>;
}
