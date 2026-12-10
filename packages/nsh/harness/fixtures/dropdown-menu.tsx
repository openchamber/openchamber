import { signal, View } from "nsh";

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
} from "../../src/ui/dropdown-menu/dropdown-menu";
import { dropdownMenuFixture as f } from "../../src/ui/dropdown-menu/dropdown-menu.states";
import { MenuAvailability } from "../../src/ui/dropdown-menu/menu-availability";
import { DropdownTrigger } from "../../src/ui/dropdown-trigger/dropdown-trigger";
import { probe } from "../probe";

function MenuFixture(props: { captureSubmenu: boolean }) {
  const checked = signal<Record<string, boolean>>(Object.fromEntries(f.checkboxes.map((item) => [item.id, item.checked])));
  const radio = signal<string>(f.radioValue);
  const sub = signal(true);
  const changed = probe("open-change");
  return (
    <View testID="fixture" class="self-start w-[480px] h-[600px] p-4 items-start bg-background text-foreground antialiased">
      <DropdownMenu
        defaultOpen
        onOpenChange={(open, reason) => {
          changed();
          probe(`open-change:${open}:${reason}`)();
        }}
        trigger={<DropdownTrigger testID={f.trigger.id} label={f.trigger.label} />}
      >
        <DropdownMenuLabel testID={f.label.id} label={f.label.text} />
        {f.items.map((item) => (
          <DropdownMenuItem
            testID={item.id}
            label={item.label}
            icon={"icon" in item ? item.icon : undefined}
            inset={"inset" in item ? item.inset : undefined}
            disabled={"disabled" in item ? item.disabled : undefined}
            onSelect={probe(`select:${item.id}`)}
          />
        ))}
        <DropdownMenuSeparator testID={f.separators[0]} />
        {f.checkboxes.map((item) => (
          <DropdownMenuCheckboxItem
            testID={item.id}
            label={item.label}
            checked={checked()[item.id] === true}
            onCheckedChange={(next) => checked.set({ ...checked(), [item.id]: next })}
          />
        ))}
        <DropdownMenuLabel testID={f.radioLabel.id} label={f.radioLabel.text} inset />
        <DropdownMenuRadioGroup value={radio()} onValueChange={(value) => radio.set(value)}>
          {f.radios.map((item) => (
            <DropdownMenuRadioItem testID={item.id} label={item.label} value={item.value} />
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator testID={f.separators[1]} />
        <DropdownMenuSub
          testID={f.sub.trigger.id}
          label={f.sub.trigger.label}
          open={props.captureSubmenu ? sub() : undefined}
          onOpenChange={props.captureSubmenu ? (open) => sub.set(open) : undefined}
        >
          {f.sub.items.map((item) => (
            <DropdownMenuItem testID={item.id} label={item.label} onSelect={probe(`select:${item.id}`)} />
          ))}
        </DropdownMenuSub>
        <MenuAvailability reason={f.reason}>
          {f.reasonItems.map((item) => (
            <DropdownMenuItem testID={item.id} label={item.label} onSelect={probe(`select:${item.id}`)} />
          ))}
          <DropdownMenuSub testID={f.reasonSub.id} label={f.reasonSub.label}>
            <DropdownMenuItem label="JSON" />
          </DropdownMenuSub>
        </MenuAvailability>
        <DropdownMenuSeparator testID={f.separators[2]} />
        <DropdownMenuItem
          testID={f.destructive.id}
          label={f.destructive.label}
          icon={f.destructive.icon}
          variant="destructive"
          onSelect={probe(`select:${f.destructive.id}`)}
        />
      </DropdownMenu>
      <View accessibilityLabel="Outside" onPress={probe("outside")} class="absolute bottom-0 end-0 size-10" />
    </View>
  );
}

export function DropdownMenuFixture() {
  return <MenuFixture captureSubmenu />;
}

export function DropdownMenuKeyboardFixture() {
  return <MenuFixture captureSubmenu={false} />;
}

export function DropdownMenuLongFixture() {
  return (
    <View testID="fixture" class="self-start w-[480px] h-[300px] p-4 items-start bg-background text-foreground antialiased">
      <DropdownMenu defaultOpen trigger={<DropdownTrigger testID="menu-trigger" label="Models" />}>
        {Array.from({ length: 60 }, (_, index) => (
          <DropdownMenuItem testID={`long-item-${index}`} label={`Model ${index}`} />
        ))}
      </DropdownMenu>
    </View>
  );
}
