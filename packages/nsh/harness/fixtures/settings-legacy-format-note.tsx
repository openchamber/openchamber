import { host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { settingsLegacyFormatNoteStates } from "../../src/ui/settings-legacy-format-note.states";
import { SettingsLegacyFormatNote } from "../../src/ui/settings-legacy-format-note";
import { probe } from "../probe";

function InteractiveNote() {
  const [initial] = settingsLegacyFormatNoteStates;
  const legacy = signal(initial.props.legacy);
  return (
    <View class="self-start gap-3 p-4">
      <Button testID="toggle-legacy" label="Toggle legacy" onPress={() => legacy.set(!legacy())} />
      <Button testID="show-uk" label="Українська" onPress={() => void showLocale("uk")} />
      <View style={{ width: initial.width }}>
        <SettingsLegacyFormatNote testID="legacy-note-live" legacy={legacy()} path={initial.props.path} />
      </View>
    </View>
  );
}

export function SettingsLegacyFormatNoteFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  if (host.params.interactive) return <InteractiveNote />;

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {settingsLegacyFormatNoteStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <SettingsLegacyFormatNote testID={id} direction={direction} {...props} />
        </View>
      ))}
    </View>
  );
}
