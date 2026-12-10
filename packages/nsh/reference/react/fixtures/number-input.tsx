import * as React from "react";

import { NumberInput } from "@/components/ui/number-input";
import { I18nProvider } from "@/lib/i18n";

import { numberInputMobileStates, numberInputStates } from "../../../src/ui/number-input/number-input.states";
import type { NumberInputState } from "../../../src/ui/number-input/number-input.states";

function Stateful(props: { state: NumberInputState }) {
  const { state } = props;
  const [value, setValue] = React.useState<number | null>(state.value);
  const box = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const root = box.current;
    if (!root) return;
    const container = root.firstElementChild;
    container?.setAttribute("data-testid", state.id);
    if (container && container.children.length === 3 && container.children[1]?.tagName === "DIV") {
      container.children[1].setAttribute("data-testid", `${state.id}-value`);
    }
    const buttons = root.querySelectorAll("button");
    buttons[0]?.setAttribute("data-testid", `${state.id}-decrease`);
    buttons[buttons.length - 1]?.setAttribute("data-testid", `${state.id}-increase`);
  }, [state.id]);
  return (
    <div ref={box}>
      <NumberInput
        aria-label={state.label}
        data-testid={`${state.id}-field`}
        value={value ?? undefined}
        min={state.min}
        max={state.max}
        step={state.step}
        disabled={state.disabled}
        placeholder={state.placeholder}
        onClear={state.clearable ? () => setValue(null) : undefined}
        onValueChange={setValue}
      />
    </div>
  );
}

function Column(props: { states: NumberInputState[] }) {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: 16, width: 160 }}>
        {props.states.map((state) => (
          <Stateful key={state.id} state={state} />
        ))}
      </div>
    </I18nProvider>
  );
}

export function NumberInputFixture() {
  return <Column states={numberInputStates} />;
}

export function NumberInputMobileFixture() {
  window.__OPENCHAMBER_SURFACE__ = "mobile";
  return <Column states={numberInputMobileStates} />;
}
