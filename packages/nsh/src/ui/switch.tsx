import { Switch as BaseSwitch } from "nsh/base";

export type SwitchProps = {
  checked: boolean;
  label: string;
  onChange?: (checked: boolean) => void;
  disabled?: boolean;
};

export function Switch(props: SwitchProps) {
  return (
    <BaseSwitch
      checked={props.checked}
      disabled={props.disabled}
      accessibilityLabel={props.label}
      onChange={({ checked }) => props.onChange?.(checked)}
      class="h-5 w-9 shrink-0 rounded-full bg-input p-0.5 shadow-[0_1px_2px_rgba(0,0,0,0.05)] checked:bg-primary disabled:opacity-50"
      trackClass="flex-1"
      thumbClass="size-4 rounded-full bg-muted-foreground shadow-[0_1px_2px_rgba(0,0,0,0.1)] transition-transform checked:translate-x-4 checked:bg-primary-foreground"
    />
  );
}
