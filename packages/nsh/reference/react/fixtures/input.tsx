import { Input } from "@/components/ui/input";

import { inputStates } from "../../../src/ui/input/input.states";

export function InputFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: 16, width: 320 }}>
      {inputStates.map((state) => (
        <Input
          key={state.id}
          data-testid={state.id}
          aria-label={state.label}
          inputSize={state.size}
          defaultValue={state.value}
          placeholder={state.placeholder}
          disabled={state.disabled}
          aria-invalid={state.invalid || undefined}
        />
      ))}
    </div>
  );
}
