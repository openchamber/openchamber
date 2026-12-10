import { SettingsLegacyFormatNote } from "@/components/sections/shared/SettingsLegacyFormatNote";
import { I18nProvider } from "@/lib/i18n";

import { settingsLegacyFormatNoteStates } from "../../../src/ui/settings-legacy-format-note.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of settingsLegacyFormatNoteStates) {
    const note = root.querySelector(`[data-testid="${id}-frame"] > p`);
    if (!note) continue;

    note.setAttribute("data-testid", id);
    note.querySelector(":scope > svg")?.setAttribute("data-testid", `${id}-icon`);
    note.querySelector(":scope > span")?.setAttribute("data-testid", `${id}-text`);
  }
}

export function SettingsLegacyFormatNoteFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: 16 }}>
        {settingsLegacyFormatNoteStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <SettingsLegacyFormatNote {...props} />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
