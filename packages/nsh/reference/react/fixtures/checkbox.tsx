import React from "react";

import { Checkbox } from "@/components/ui/checkbox";

import { checkboxStates } from "../../../src/ui/checkbox.states";
import type { CheckboxState } from "../../../src/ui/checkbox.states";

function Labelled({ state }: { state: CheckboxState }) {
  const [checked, setChecked] = React.useState(state.checked);
  const box = React.useRef<HTMLSpanElement>(null);
  React.useLayoutEffect(() => {
    const root = box.current?.querySelector<HTMLElement>('[role="checkbox"]');
    if (root) root.dataset.testid = state.id;
    const mark = root?.querySelector<HTMLElement>("svg");
    if (mark && (state.checked || state.indeterminate)) mark.dataset.testid = `${state.id}-mark`;
  }, [state.id]);
  return (
    <span ref={box} style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
      <Checkbox
        checked={checked}
        onChange={setChecked}
        indeterminate={state.indeterminate}
        disabled={state.disabled}
        ariaLabel={state.label}
      />
      <span data-testid={`${state.id}-label`} className="typography-ui-label text-foreground">{state.label}</span>
    </span>
  );
}

function InClickableParent() {
  const [on, setOn] = React.useState(false);
  const row = React.useRef<HTMLButtonElement>(null);
  React.useLayoutEffect(() => {
    const root = row.current?.querySelector<HTMLElement>('[role="checkbox"]');
    if (root) root.dataset.testid = "nested";
  }, []);
  return (
    <button
      ref={row}
      type="button"
      data-testid="parent"
      onClick={() => setOn((value) => !value)}
      style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: 0, border: 0, background: "none", color: "inherit", font: "inherit", fontSize: 13.5, lineHeight: "20px" }}
    >
      <Checkbox checked={on} onChange={setOn} ariaLabel="Draft" />
      <span data-testid="nested-label" className="typography-ui-label text-foreground">Draft</span>
    </button>
  );
}

export function CheckboxFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {checkboxStates.map((state) => (
        <Labelled key={state.id} state={state} />
      ))}
      <InClickableParent />
    </div>
  );
}
