import { Textarea } from "@/components/ui/textarea";
import { I18nProvider } from "@/lib/i18n";

import { TEXTAREA_WIDTH, textareaStates } from "../../../src/ui/textarea.states";
import { Tagger } from "./tag";

const tag = (root: HTMLElement) => {
  root.querySelectorAll<HTMLElement>("[data-state-id]").forEach((cell) => {
    const id = cell.dataset.stateId;
    const set = (el: Element | null | undefined, name: string) => {
      if (el && el.getAttribute("data-testid") !== name) el.setAttribute("data-testid", name);
    };
    const field = cell.querySelector("textarea");
    set(field, `${id}-field`);
    if (cell.dataset.simple !== "true") set(cell.firstElementChild, `${id}`);
    set(cell.querySelector('[role="separator"]'), `${id}-resize`);
  });
};

export function TextareaFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: 16, width: TEXTAREA_WIDTH + 32 }}>
        {textareaStates.map((state) => (
          <div key={state.id} data-state-id={state.id} data-simple={state.simple ? "true" : undefined}>
            <Textarea
              defaultValue={state.value}
              placeholder={state.placeholder}
              disabled={state.disabled}
              hasError={state.invalid}
              simple={state.simple}
              aria-label={state.label}
            />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
