import * as React from "react";

import { SnippetAliasesField } from "@/components/sections/snippets/SnippetAliasesField";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/de";

import { snippetAliasesFieldStates } from "../../../src/ui/snippet-aliases-field.states";
import type { SnippetAliasesFieldState } from "../../../src/ui/snippet-aliases-field.states";

function StatefulField({ state }: { state: SnippetAliasesFieldState }) {
  const { id, width, direction, props } = state;
  const [aliases, setAliases] = React.useState(props.aliases);
  const frame = React.useRef<HTMLDivElement>(null);

  React.useLayoutEffect(() => {
    const field = frame.current?.firstElementChild;
    if (!field) return;
    field.setAttribute("data-testid", id);
    field.querySelector(":scope > input")?.setAttribute("data-testid", `${id}-input`);
    field.querySelectorAll(":scope > span").forEach((chip, index) => {
      const alias = aliases[index];
      chip.setAttribute("data-testid", `${id}-chip-${alias}`);
      chip.querySelector("button")?.setAttribute("data-testid", `${id}-remove-${alias}`);
    });
  }, [aliases, id]);

  return (
    <div ref={frame} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
      <SnippetAliasesField aliases={aliases} onChange={setAliases} className={props.className} />
    </div>
  );
}

export function SnippetAliasesFieldFixture() {
  React.useLayoutEffect(() => {
    useI18nStore.setState({ locale: "de", dictionary: dict, loadingLocale: null });
  }, []);

  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {snippetAliasesFieldStates.map((state) => <StatefulField key={state.id} state={state} />)}
      </div>
    </I18nProvider>
  );
}
