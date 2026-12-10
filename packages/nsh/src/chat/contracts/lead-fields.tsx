import { Input, TextView } from "nsh/base";

export function LeadProse(props: { text: string; muted?: boolean }) {
  return <TextView markdown={props.text} class={`w-full text-[13px] ${props.muted ? "text-muted-foreground" : "text-foreground"}`} />;
}

export function LeadNoteField(props: {
  value: string;
  placeholder: string;
  label: string;
  disabled: boolean;
  autoFocus: boolean;
  onNote: (text: string) => void;
}) {
  return (
    <Input
      multiline
      maxLength={4000}
      value={props.value}
      placeholder={props.placeholder}
      accessibilityLabel={props.label}
      autoFocus={props.autoFocus}
      readonly={props.disabled}
      onChange={({ value }) => { if (!props.disabled) props.onNote(value); }}
      class="min-h-10 w-full rounded-md bg-field-bg px-3 py-2 text-[13px] text-foreground"
    />
  );
}
