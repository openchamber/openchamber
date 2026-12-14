import { useEffect, useState } from "react";

import { Command, CommandGroup, CommandInput, CommandList } from "@/components/ui/command";
import { MessageHitItem } from "@/components/ui/commandPaletteMessages";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import {
  commandPaletteMessagesStates,
  messageChosenId,
  messageFixtureLocale,
  messageStateId,
} from "../../../src/ui/command-palette-messages.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const frame of commandPaletteMessagesStates) {
    const box = root.querySelector(`[data-testid="${frame.id}-frame"]`);
    box?.querySelector("[cmdk-root]")?.setAttribute("data-testid", `${frame.id}-root`);
    for (const state of frame.rows) {
      const { hit } = state;
      const row = box?.querySelector(`[cmdk-item][data-value="message:${hit.role}:${hit.id}"]`);
      const id = messageStateId(frame, state);
      row?.setAttribute("data-testid", id);
      row?.querySelector(":scope > svg")?.setAttribute("data-testid", `${id}-icon`);
      if (hit.snippet) row?.querySelector(":scope > span > span:first-child")?.setAttribute("data-testid", `${id}-snippet`);
      const metadata = row?.querySelector(":scope > span > span:last-child");
      const parts = ["title", ...(state.projectLabel ? ["project"] : []), ...(hit.archived ? ["archived"] : []), "date"];
      parts.forEach((part, index) => metadata?.children[index]?.setAttribute("data-testid", `${id}-${part}`));
    }
  }
}

function MessageFrame({ frame }: { frame: (typeof commandPaletteMessagesStates)[number] }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const { t } = useI18n();
  const label = t("commandPalette.messages.placeholder");
  return (
    <div data-testid={`${frame.id}-frame`} dir={frame.direction} style={{ width: frame.width, height: frame.height }}>
      {chosen ? <div data-testid={chosen} style={{ width: 4, height: 4 }} /> : (
        <Command label={label} loop shouldFilter={false}>
          <CommandInput
            placeholder={label}
            onKeyDown={(event) => {
              if (event.key === "Escape" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                setChosen(`${frame.id}-cancelled`);
              }
            }}
          />
          <CommandList>
            <CommandGroup>
              {frame.rows.map((state) => {
                const id = messageStateId(frame, state);
                return <MessageHitItem key={id} hit={state.hit} projectLabel={state.projectLabel} onSelect={() => setChosen(messageChosenId(id))} />;
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      )}
    </div>
  );
}

export function MessageHitItemFixture() {
  const locale = useI18nStore((state) => state.locale);
  useEffect(() => {
    void useI18nStore.getState().setLocale(messageFixtureLocale);
  }, []);

  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {locale === messageFixtureLocale ? commandPaletteMessagesStates.map((frame) => <MessageFrame key={frame.id} frame={frame} />) : null}
      </div>
      {locale === messageFixtureLocale ? <Tagger apply={tag} /> : null}
    </I18nProvider>
  );
}
