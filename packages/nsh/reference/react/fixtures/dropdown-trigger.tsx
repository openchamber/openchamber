import { Icon } from "@/components/icon/Icon";
import { dropdownTriggerVariants, INLINE_DROPDOWN_TRIGGER_CLASS } from "@/components/ui/dropdown-trigger";
import { cn } from "@/lib/utils";

import { dropdownTriggerStates } from "../../../src/ui/dropdown-trigger/dropdown-trigger.states";

export function DropdownTriggerFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {dropdownTriggerStates.map((state) => (
        <button
          key={state.id}
          type="button"
          data-testid={state.id}
          disabled={state.disabled}
          aria-invalid={state.invalid || undefined}
          aria-expanded={state.open ? true : undefined}
          data-popup-open={state.open ? "" : undefined}
          className={state.inline ? cn(INLINE_DROPDOWN_TRIGGER_CLASS, "gap-1.5 px-1.5") : dropdownTriggerVariants({ size: state.size })}
        >
          <span>{state.label}</span>
          <Icon name="arrow-down-s" className={state.inline ? "size-4 text-muted-foreground" : undefined} />
        </button>
      ))}
    </div>
  );
}
