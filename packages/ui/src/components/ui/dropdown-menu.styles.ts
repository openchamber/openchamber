export const dropdownMenuPopupClass = "oc-glass-popover oc-glass-floating app-region-no-drag oc-popup-motion data-[starting-style]:opacity-0 data-[starting-style]:scale-95 data-[ending-style]:opacity-0 data-[ending-style]:scale-95 z-50 max-h-[var(--available-height)] min-w-[8rem] origin-[var(--transform-origin)] overflow-visible rounded-xl p-1";
export const dropdownMenuScrollClass = "overlay-scrollbar-target overflow-y-auto max-w-[calc(100vw-10px-var(--oc-safe-area-left,0px)-var(--oc-safe-area-right,0px))]";

const menuRowClass = "data-[highlighted]:bg-interactive-hover hover:bg-interactive-hover relative flex min-h-7 cursor-pointer gap-2 rounded-md py-1 typography-ui-label outline-hidden select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 forced-colors:data-[highlighted]:outline-solid forced-colors:data-[highlighted]:outline-1 forced-colors:data-[highlighted]:-outline-offset-1 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5";
const actionRowClass = `${menuRowClass} items-center px-2 [&_svg:not([class*='text-'])]:text-muted-foreground`;

export const dropdownMenuItemClass = `${actionRowClass} data-[variant=destructive]:text-destructive data-[variant=destructive]:*:[svg]:!text-destructive [&.text-destructive_svg]:!text-destructive`;
export const dropdownMenuSubTriggerClass = `${actionRowClass} data-[popup-open]:bg-interactive-hover`;
export const dropdownMenuChoiceClass = `${menuRowClass} items-start ps-2 pe-8`;
export const dropdownMenuSeparatorClass = "bg-border -mx-1 my-0.5 h-px";
