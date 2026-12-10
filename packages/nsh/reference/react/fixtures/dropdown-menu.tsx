import { useLayoutEffect, useRef, useState } from "react";

import { Icon } from "@/components/icon/Icon";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { dropdownTriggerVariants } from "@/components/ui/dropdown-trigger";
import { MenuAvailability } from "@/components/ui/menu-availability";

import { dropdownMenuFixture as f } from "../../../src/ui/dropdown-menu/dropdown-menu.states";

export function DropdownMenuFixture() {
  const trigger = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    const element = trigger.current;
    if (!element) return;
    element.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    setAnchor(element);
  }, []);
  return (
    <div data-slot="dialog-content" style={{ position: "relative", width: 480, height: 600, padding: 16, boxSizing: "border-box" }}>
      <DropdownMenu open={anchor !== null}>
        <DropdownMenuTrigger asChild>
          <button ref={trigger} type="button" data-testid={f.trigger.id} className={dropdownTriggerVariants()}>
            <span>{f.trigger.label}</span>
            <Icon name="arrow-down-s" />
          </button>
        </DropdownMenuTrigger>
        {anchor ? (
          <DropdownMenuContent data-testid={f.content} anchor={anchor} align="start">
            <DropdownMenuLabel data-testid={f.label.id}>{f.label.text}</DropdownMenuLabel>
            {f.items.map((item) => (
              <DropdownMenuItem key={item.id} data-testid={item.id} inset={"inset" in item ? item.inset : undefined} disabled={"disabled" in item ? item.disabled : undefined}>
                {"icon" in item ? <Icon name={item.icon} /> : null}
                {item.label}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator data-testid={f.separators[0]} />
            {f.checkboxes.map((item) => (
              <DropdownMenuCheckboxItem key={item.id} data-testid={item.id} defaultChecked={item.checked}>
                {item.label}
              </DropdownMenuCheckboxItem>
            ))}
            <DropdownMenuLabel data-testid={f.radioLabel.id} inset>{f.radioLabel.text}</DropdownMenuLabel>
            <DropdownMenuRadioGroup defaultValue={f.radioValue}>
              {f.radios.map((item) => (
                <DropdownMenuRadioItem key={item.id} data-testid={item.id} value={item.value}>
                  {item.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator data-testid={f.separators[1]} />
            <DropdownMenuSub defaultOpen>
              <DropdownMenuSubTrigger data-testid={f.sub.trigger.id}>{f.sub.trigger.label}</DropdownMenuSubTrigger>
              <DropdownMenuSubContent data-testid={f.sub.content}>
                {f.sub.items.map((item) => (
                  <DropdownMenuItem key={item.id} data-testid={item.id}>{item.label}</DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <MenuAvailability reason={f.reason}>
              {f.reasonItems.map((item) => (
                <DropdownMenuItem key={item.id} data-testid={item.id}>{item.label}</DropdownMenuItem>
              ))}
              <DropdownMenuSub>
                <DropdownMenuSubTrigger data-testid={f.reasonSub.id}>{f.reasonSub.label}</DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  <DropdownMenuItem>JSON</DropdownMenuItem>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            </MenuAvailability>
            <DropdownMenuSeparator data-testid={f.separators[2]} />
            <DropdownMenuItem data-testid={f.destructive.id} variant="destructive">
              <Icon name={f.destructive.icon} />
              {f.destructive.label}
            </DropdownMenuItem>
          </DropdownMenuContent>
        ) : null}
      </DropdownMenu>
    </div>
  );
}
