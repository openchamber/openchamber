import * as React from "react";

import type { InlinePicker, InlinePickerHandle, InlinePickerRenderProps } from "@/components/inline-picker/useInlinePicker";
import { useTextareaInlinePicker } from "@/components/inline-picker/useTextareaInlinePicker";
import { I18nProvider } from "@/lib/i18n";

import { INLINE_PICKER_FRUITS, INLINE_PICKER_TRIGGER, useInlinePickerStates } from "../../../src/ui/use-inline-picker.states";
import { PortalsInFixture } from "./portals";

function FruitList({ id, ...props }: InlinePickerRenderProps & { id: string }) {
  const items = INLINE_PICKER_FRUITS.filter((fruit) => fruit.startsWith(props.query.toLowerCase()));
  const [highlighted, setHighlighted] = React.useState(0);
  React.useImperativeHandle(props.ref, (): InlinePickerHandle => ({
    hasResults: () => items.length > 0,
    handleKeyDown: (key) => {
      if (key === "ArrowDown") setHighlighted((current) => (current + 1) % items.length);
      else if (key === "ArrowUp") setHighlighted((current) => (current - 1 + items.length) % items.length);
      else if (key === "Escape") props.close();
      else props.write(`${items[highlighted]} `);
    },
  }));
  return (
    <div data-testid={`${id}-picker`} style={{ ...props.style, display: "flex", flexDirection: "column" }}>
      <div data-testid={`${id}-list`} role="listbox" className="flex flex-col gap-0.5 rounded-[10px] border border-border bg-popover p-1">
        {items.length === 0 ? (
          <div data-testid={`${id}-empty`} className="px-2 py-1.5 typography-meta text-muted-foreground">No fruit</div>
        ) : (
          items.map((fruit, index) => (
            <div
              key={fruit}
              data-testid={`${id}-option-${fruit}`}
              role="option"
              aria-selected={index === highlighted}
              onClick={() => props.write(`${fruit} `)}
              className={`rounded-md px-2 py-1.5 typography-meta ${index === highlighted ? "bg-[var(--interactive-selection)]" : ""}`}
            >
              {fruit}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function Field({ id, width, direction, value }: { id: string; width: number; direction: "ltr" | "rtl"; value: string }) {
  const fieldRef = React.useRef<HTMLTextAreaElement>(null);
  const [text, setText] = React.useState(value);
  const pickers = React.useMemo<InlinePicker[]>(() => [{
    id: "fruit",
    width: 220,
    match: (current, at) => {
      const found = INLINE_PICKER_TRIGGER.exec(current.slice(0, at));
      return found ? { from: at - found[0].length, query: found[1] } : null;
    },
    render: (props) => <FruitList {...props} id={id} />,
  }], [id]);
  const picker = useTextareaInlinePicker(fieldRef, pickers);
  return (
    <div data-testid={`${id}-frame`} dir={direction} style={{ width, display: "flex", flexDirection: "column" }}>
      <textarea
        ref={fieldRef}
        data-testid={id}
        aria-label="Message"
        value={text}
        onChange={(event) => setText(event.target.value)}
        className="h-[63px] w-full resize-none rounded-lg bg-[var(--field-bg)] px-2.5 py-2 text-[14px] leading-[21px] text-foreground outline-none"
      />
      {picker}
    </div>
  );
}

export function UseInlinePickerFixture() {
  return (
    <I18nProvider>
      <PortalsInFixture />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: "300px 16px 16px" }}>
        {useInlinePickerStates.map((state) => (
          <Field key={state.id} {...state} />
        ))}
      </div>
    </I18nProvider>
  );
}
