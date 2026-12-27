import { cleanup, context, effect, keymap, signal, Text, untracked, View, windowSize } from "nsh";
import type { Bounds, JSX, ViewRef } from "nsh";
import { Menu, MenuItem, MenuSeparator, Popover, Submenu } from "nsh/base";
import type { Align, MenuProps, OpenChangeReason, Placement } from "nsh/base";

import { DialogCollisionBoundary } from "../dialog/collision-boundary";
import { FLOATING_SHADOW } from "../elevation";
import { FOCUS_FILL } from "../focus";
import { Icon } from "../icon";
import type { IconName } from "../icon";
import { Input, type InputProps } from "../input/input";
import { takesTooltipPress } from "../tooltip-hold";
import { DROPDOWN_NAVIGATION_KEYS, nextNavigableItem } from "./dropdown-navigation";
import type { DropdownNavigationKey } from "./dropdown-navigation";
import { useMenuDisabledReason } from "./menu-availability";
import { holdAreaWhileOpen, MenuHeldArea, menuTriggerClass } from "./menu-held-area";
import { MenuTooltipScope, useMenuTooltipScope, useMenuWindowDismiss } from "./menu-window-dismiss";
import { MainCollisionBoundary } from "./main-collision-boundary";

export type DropdownOpenChangeReason = OpenChangeReason | "windowBlur";

type Entry = {
  level: number;
  disabled: () => boolean;
  node: ViewRef | null;
  row: ViewRef | null;
};

async function inScreenOrder(entries: readonly Entry[]) {
  const placed = await Promise.all(entries.map(async (entry) => ({ entry, at: await entry.row?.measure() })));
  return placed
    .filter((item) => item.at)
    .sort((a, b) => (a.at?.pagePosition.y ?? 0) - (b.at?.pagePosition.y ?? 0))
    .map((item) => item.entry);
}

function createRegistry() {
  const entries: Entry[] = [];
  const focused = signal<Entry | null>(null);
  const mounted = signal(0);
  let levels = 0;
  let queue: Promise<void> = Promise.resolve();
  return {
    focused,
    nextLevel: () => ++levels,
    add(entry: Entry) {
      entries.push(entry);
      return () => {
        const at = entries.indexOf(entry);
        if (at >= 0) entries.splice(at, 1);
        if (focused() === entry) focused.set(null);
      };
    },
    move(key: DropdownNavigationKey) {
      queue = queue.then(async () => {
        const ordered = await inScreenOrder(entries);
        nextNavigableItem(ordered, focused(), key, 0)?.node?.focus();
      });
    },
    mountEntry(entry: Entry, node: ViewRef) {
      entry.node = node;
      mounted.set(untracked(mounted) + 1);
    },
    focusFirst(level: number) {
      mounted();
      const available = entries.filter((entry) => entry.level === level && entry.node && !entry.disabled());
      if (available.length === 0) return false;
      void inScreenOrder(available).then((ordered) => {
        (ordered[0] ?? available[0])?.node?.focus();
      });
      return true;
    },
  };
}

type Registry = ReturnType<typeof createRegistry>;

const MenuRegistry = context<Registry | null>(null);

const BASE_UI_COLLISION_PADDING = 5;

const windowWidthCap = () => `max-w-[${windowSize().width - 2 * BASE_UI_COLLISION_PADDING}px]`;
const MenuLevel = context<number>(0);

export function DropdownMenuSearchInput(props: InputProps) {
  const registry = MenuRegistry();
  const level = MenuLevel();
  const focused = signal(false);
  effect(() => {
    if (!focused() || !registry) return;
    return keymap.bind("down", () => { registry.focusFirst(level); }, {
      when: "always", forFocus: true, overFocused: true,
    });
  });
  return <Input {...props}
    value={props.value}
    onFocus={() => { focused.set(true); props.onFocus?.(); }}
    onBlur={() => { focused.set(false); props.onBlur?.(); }} />;
}

function useEntry(disabled: () => boolean) {
  const registry = MenuRegistry();
  const entry: Entry = { level: MenuLevel(), disabled, node: null, row: null };
  const remove = registry?.add(entry);
  if (remove) cleanup(remove);
  return {
    hasFocus: () => registry?.focused() === entry,
    ref: (node: ViewRef) => {
      registry?.mountEntry(entry, node);
    },
    rowRef: (node: ViewRef) => {
      entry.row = node;
    },
    onFocusIn: () => registry?.focused.set(entry),
    onFocusOut: () => {
      if (registry?.focused() === entry) registry.focused.set(null);
    },
  };
}

export const DROPDOWN_MENU_POPUP_CLASS =
  `pointer-events-auto min-w-[8rem] rounded-xl p-1 bg-dropdown-popup-bg text-surface-elevated-foreground antialiased backdrop-blur-[22px] dark:backdrop-blur-[26px] ${FLOATING_SHADOW} transition duration-[251ms] ease-[cubic-bezier(0.26,0.2,0.13,1)] motion-reduce:transition-opacity`;

export const DROPDOWN_MENU_SUB_POPUP_CLASS = `${DROPDOWN_MENU_POPUP_CLASS} origin-top-left rtl:origin-top-right`;

export const DROPDOWN_MENU_SUB_ALIGN_OFFSET = 4;

export const DROPDOWN_MENU_POPUP_STARTING_CLASS = "opacity-0 scale-95";
export const DROPDOWN_MENU_POPUP_ENDING_CLASS = "opacity-0 scale-95 duration-[110ms] ease-in";

export const DROPDOWN_MENU_ORIGIN = {
  bottom: { start: "origin-top-left rtl:origin-top-right", center: "origin-top", end: "origin-top-right rtl:origin-top-left" },
  top: { start: "origin-bottom-left rtl:origin-bottom-right", center: "origin-bottom", end: "origin-bottom-right rtl:origin-bottom-left" },
  right: { start: "origin-top-left", center: "origin-left", end: "origin-bottom-left" },
  left: { start: "origin-top-right", center: "origin-right", end: "origin-bottom-right" },
} satisfies Record<Placement, Record<Align, string>>;

const ROW = "relative flex-row gap-2 rounded-[9px] text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] hover:bg-interactive-hover focus-visible:bg-interactive-hover";

export const DROPDOWN_MENU_ITEM_CLASS = `group ${ROW} ${FOCUS_FILL} items-center px-2 py-1 disabled:bg-transparent disabled:opacity-50 data-destructive:text-destructive data-destructive:hover:bg-dropdown-item-destructive-hover data-destructive:focus-visible:bg-dropdown-item-destructive-hover`;

export const META_TEXT = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

const CHECKABLE_ITEM_CLASS = `group ${ROW} items-start py-1 ps-2 pe-8 disabled:bg-transparent disabled:opacity-50`;

export const DROPDOWN_MENU_SUB_TRIGGER_CLASS = `${ROW} ${FOCUS_FILL} items-center px-2 py-1`;

export type DropdownMenuProps = {
  trigger: JSX.Element;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean, reason: DropdownOpenChangeReason) => void;
  side?: Placement;
  align?: Align;
  sideOffset?: number;
  alignOffset?: number;
  margin?: number;
  collisionPadding?: number;
  collisionSide?: MenuProps["collisionSide"];
  constrainToMain?: boolean;
  portalToBody?: boolean;
  modal?: boolean;
  /** The popup was placed: its side, its frame in the root view (its whole box) and the room on that side. */
  onPosition?: (event: { placement: Placement; bounds: Bounds; available: { width: number; height: number } }) => void;
  contentClass?: string;
  testID?: string;
  children?: JSX.Element;
};

export function DropdownMenu(props: DropdownMenuProps) {
  const own = signal(props.defaultOpen ?? false);
  const isOpen = () => props.open ?? own();
  const change = (open: boolean, reason: DropdownOpenChangeReason) => {
    props.onOpenChange?.(open, reason);
    if (props.open === undefined) own.set(open);
  };
  const registry = createRegistry();
  const tooltipScope = useMenuWindowDismiss(isOpen, () => change(false, "windowBlur"), () => {
    const bindings = Object.fromEntries(
      Object.entries(DROPDOWN_NAVIGATION_KEYS).map(([keystroke, key]) => [keystroke, () => registry.move(key)]),
    );
    cleanup(keymap.bind(bindings, { when: "always" }));
  });
  const heldArea = MenuHeldArea();
  holdAreaWhileOpen(() => isOpen() && props.modal !== false, () => props.portalToBody ? undefined : heldArea);
  const side = () => props.side ?? "bottom";
  const align = () => props.align ?? "start";
  const landed = signal<{ side: Placement; align: Align } | null>(null);
  const origin = () => DROPDOWN_MENU_ORIGIN[landed()?.side ?? side()][landed()?.align ?? align()];
  const place = (event: { placement: Placement; align?: Align; bounds: Bounds; available: { width: number; height: number } }) => {
    const next = { side: event.placement, align: event.align ?? align() };
    const last = untracked(landed);
    if (last?.side !== next.side || last.align !== next.align) landed.set(next);
    props.onPosition?.({ placement: event.placement, bounds: event.bounds, available: event.available });
  };
  const main = MainCollisionBoundary();
  const dialog = DialogCollisionBoundary();
  return (
    <Menu
      testID={props.testID}
      class={menuTriggerClass()}
      open={isOpen()}
      onOpenChange={({ open, reason }) => change(open, reason)}
      presentation="popover"
      placement={side()}
      align={align()}
      offset={props.sideOffset ?? 4}
      alignOffset={props.alignOffset ?? 0}
      margin={props.margin}
      collisionPadding={props.collisionPadding ?? (props.margin === undefined ? BASE_UI_COLLISION_PADDING : undefined)}
      collisionBoundary={(props.constrainToMain ? main?.() : props.portalToBody ? null : dialog?.()) ?? undefined}
      collisionSide={props.collisionSide}
      collisionAlign="flip"
      onPosition={place}
      popupClass={[DROPDOWN_MENU_POPUP_CLASS, origin(), windowWidthCap(), props.contentClass].filter(Boolean).join(" ")}
      popupStartingClass={DROPDOWN_MENU_POPUP_STARTING_CLASS}
      popupEndingClass={DROPDOWN_MENU_POPUP_ENDING_CLASS}
      trigger={props.trigger}
    >
      <MenuTooltipScope.Provider value={tooltipScope}>
        <MenuRegistry.Provider value={registry}>
          <MenuLevel.Provider value={0}>{props.children}</MenuLevel.Provider>
        </MenuRegistry.Provider>
      </MenuTooltipScope.Provider>
    </Menu>
  );
}

export function MenuPopover(props: Parameters<typeof Popover>[0] & { open: boolean }) {
  const tooltipScope = useMenuTooltipScope(() => props.open);
  return (
    <Popover {...props} class={menuTriggerClass()}>
      <MenuTooltipScope.Provider value={tooltipScope}>{props.children}</MenuTooltipScope.Provider>
    </Popover>
  );
}

export function DropdownMenuNavigation(props: { open: () => boolean; children?: JSX.Element }) {
  const registry = createRegistry();
  effect(() => {
    if (!props.open()) return;
    const bindings = Object.fromEntries(
      Object.entries(DROPDOWN_NAVIGATION_KEYS).map(([keystroke, key]) => [keystroke, () => registry.move(key)]),
    );
    return keymap.bind(bindings, { when: "always" });
  });
  return (
    <MenuRegistry.Provider value={registry}>
      <MenuLevel.Provider value={0}>{props.children}</MenuLevel.Provider>
    </MenuRegistry.Provider>
  );
}

export function DropdownMenuLabel(props: { label: string; inset?: boolean; meta?: boolean; truncate?: boolean; testID?: string }) {
  return (
    <View testID={props.testID} class={`items-start px-2 py-1 ${props.inset ? "ps-8" : ""}`}>
      <Text class={`${props.meta ? META_TEXT : "text-[13.5px] leading-[20px] font-medium"} text-muted-foreground ${props.truncate ? "max-w-full truncate" : ""}`}>{props.label}</Text>
    </View>
  );
}

export type DropdownMenuItemProps = {
  label?: string;
  icon?: IconName;
  iconClass?: string;
  children?: JSX.Element;
  variant?: "default" | "destructive";
  inset?: boolean;
  disabled?: boolean;
  closeOnSelect?: boolean;
  expanded?: boolean;
  onSelect?: () => void;
  accessibilityLabel?: string;
  testID?: string;
  class?: string;
  /** The item's own view, for a menu that moves the focus into its list. */
  itemRef?: (node: ViewRef) => void;
};

export function DropdownMenuItem(props: DropdownMenuItemProps) {
  const reason = useMenuDisabledReason();
  const disabled = () => Boolean(reason()) || props.disabled === true;
  const tracked = useEntry(disabled);
  return (
    <View ref={tracked.rowRef} onFocusIn={tracked.onFocusIn} onFocusOut={tracked.onFocusOut}>
      <MenuItem
        ref={(node) => {
          tracked.ref(node);
          props.itemRef?.(node);
        }}
        testID={props.testID}
        disabled={disabled()}
        destructive={props.variant === "destructive"}
        closeOnSelect={props.closeOnSelect}
        onSelect={() => {
          if (!takesTooltipPress()) props.onSelect?.();
        }}
        accessibilityLabel={props.accessibilityLabel ?? props.label}
        // React's Base UI marks the highlighted row with `data-highlighted`; NSH's highlight is the
        // row's focus, so the focused item reports itself as the selected one for assistive tech.
        accessibilityState={{ selected: tracked.hasFocus(), expanded: props.expanded }}
        class={[DROPDOWN_MENU_ITEM_CLASS, props.inset ? "ps-8" : "", props.class].filter(Boolean).join(" ")}
      >
        {props.icon ? <Icon name={props.icon} class={`${props.iconClass ?? "size-3.5"} text-muted-foreground group-data-destructive:text-destructive`} /> : null}
        {props.label === undefined ? props.children : <Text>{props.label}</Text>}
      </MenuItem>
    </View>
  );
}

function CheckMark() {
  return (
    <View class="pointer-events-none absolute end-2 size-3.5 items-center justify-center opacity-0 group-checked:opacity-100">
      <Icon name="check" class="size-3 text-foreground" />
    </View>
  );
}

type CheckableProps = {
  label: string;
  description?: string;
  /** A leading icon, as React's DropdownMenuCheckboxItem children carry (the diff view options row). */
  icon?: IconName;
  leading?: JSX.Element;
  detail?: string;
  detailClass?: string;
  truncate?: boolean;
  disabled?: boolean;
  closeOnSelect?: boolean;
  testID?: string;
  class?: string;
};

function CheckableItem(props: CheckableProps & { role: "menuitemcheckbox" | "menuitemradio"; checked: boolean; onSelect: () => void }) {
  const reason = useMenuDisabledReason();
  const disabled = () => Boolean(reason()) || props.disabled === true;
  const tracked = useEntry(disabled);
  return (
    <View ref={tracked.rowRef} onFocusIn={tracked.onFocusIn} onFocusOut={tracked.onFocusOut}>
      <MenuItem
        ref={tracked.ref}
        testID={props.testID}
        role={props.role}
        checked={props.checked}
        disabled={disabled()}
        closeOnSelect={props.closeOnSelect ?? false}
        onSelect={props.onSelect}
        class={[CHECKABLE_ITEM_CLASS, props.class].filter(Boolean).join(" ")}
      >
        {props.icon ? <Icon name={props.icon} class="size-4" /> : null}
        {props.leading}
        {props.description === undefined ? <Text class={`min-w-0 ${props.detail === undefined ? "shrink" : "flex-1"} ${props.truncate ? "truncate" : ""}`}>{props.label}</Text> : (
          <View class="min-w-0 shrink">
            <Text>{props.label}</Text>
            <Text class="max-w-48 text-[12.5px] leading-[18px] text-muted-foreground">{props.description}</Text>
          </View>
        )}
        {props.detail === undefined ? null : <Text class={`shrink-0 ${META_TEXT} text-muted-foreground ${props.detailClass ?? ""}`}>{props.detail}</Text>}
        <CheckMark />
      </MenuItem>
    </View>
  );
}

export function DropdownMenuCheckboxItem(props: CheckableProps & { checked: boolean; onCheckedChange?: (checked: boolean) => void }) {
  return (
    <CheckableItem
      {...props}
      role="menuitemcheckbox"
      checked={props.checked}
      onSelect={() => props.onCheckedChange?.(!props.checked)}
    />
  );
}

type RadioGroupValue = { value: () => string | null; select: (value: string) => void };

const RadioGroup = context<RadioGroupValue | null>(null);

export function DropdownMenuRadioGroup(props: { value: string | null; onValueChange?: (value: string) => void; children?: JSX.Element }) {
  return (
    <RadioGroup.Provider value={{ value: () => props.value, select: (value) => props.onValueChange?.(value) }}>
      {props.children}
    </RadioGroup.Provider>
  );
}

export function DropdownMenuRadioItem(props: CheckableProps & { value: string }) {
  const group = RadioGroup();
  return (
    <CheckableItem
      {...props}
      role="menuitemradio"
      checked={group?.value() === props.value}
      onSelect={() => group?.select(props.value)}
    />
  );
}

export function DropdownMenuSeparator(props: { testID?: string }) {
  return <MenuSeparator testID={props.testID} class="-mx-1 my-0.5 h-px bg-border" />;
}

export type DropdownMenuSubProps = {
  label: string;
  contentClass?: string;
  icon?: IconName;
  face?: JSX.Element;
  detail?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  disabled?: boolean;
  testID?: string;
  children?: JSX.Element;
};

export function DropdownMenuSub(props: DropdownMenuSubProps) {
  const dialog = DialogCollisionBoundary();
  const registry = MenuRegistry();
  const reason = useMenuDisabledReason();
  const disabled = () => Boolean(reason()) || props.disabled === true;
  const tracked = useEntry(disabled);
  const level = registry?.nextLevel() ?? 0;
  const enterRequested = signal(false);
  effect(() => {
    if (props.open === undefined || disabled() || !tracked.hasFocus()) return;
    const enter = () => {
      enterRequested.set(true);
      if (!props.open) props.onOpenChange?.(true);
    };
    return keymap.bind({ right: enter, enter, space: enter }, { forFocus: true, overFocused: true });
  });
  effect(() => {
    if (!enterRequested() || !props.open) return;
    if (!tracked.hasFocus() || registry?.focusFirst(level)) enterRequested.set(false);
  });
  return (
    <View ref={tracked.rowRef}>
      <Submenu
        open={props.open}
        offset={-4}
        alignOffset={DROPDOWN_MENU_SUB_ALIGN_OFFSET}
        collisionPadding={BASE_UI_COLLISION_PADDING}
        collisionBoundary={dialog?.() ?? undefined}
        popupClass={[DROPDOWN_MENU_SUB_POPUP_CLASS, windowWidthCap(), props.contentClass].filter(Boolean).join(" ")}
        disabled={disabled()}
        onOpenChange={({ open }) => props.onOpenChange?.(open)}
        trigger={
          <View
            ref={tracked.ref}
            testID={props.testID}
            disabled={disabled()}
            onFocus={tracked.onFocusIn}
            onBlur={tracked.onFocusOut}
            class={DROPDOWN_MENU_SUB_TRIGGER_CLASS}
          >
            {props.face ?? (
              <>
                {props.icon ? <Icon name={props.icon} class="size-3.5 text-muted-foreground" /> : null}
                <Text class={props.icon || props.detail ? "flex-1" : undefined}>{props.label}</Text>
                {props.detail ? <Text class="ms-4 text-muted-foreground">{props.detail}</Text> : null}
              </>
            )}
            <Icon name="arrow-right-s" class="ms-auto size-3.5 text-muted-foreground" />
          </View>
        }
      >
        <MenuLevel.Provider value={level}>
          {props.children}
        </MenuLevel.Provider>
      </Submenu>
    </View>
  );
}
