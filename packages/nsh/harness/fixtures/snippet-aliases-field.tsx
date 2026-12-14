import { host, platform, signal, View } from "nsh";
import { addTranslations, setLocale } from "nsh/i18n";

import german from "../../src/lib/i18n/catalogs/de.json";
import { SnippetAliasesField } from "../../src/ui/snippet-aliases-field";
import { snippetAliasesFieldStates } from "../../src/ui/snippet-aliases-field.states";
import type { SnippetAliasesFieldState } from "../../src/ui/snippet-aliases-field.states";
import { probe } from "../probe";

function StatefulField({ state }: { state: SnippetAliasesFieldState }) {
  const { id, width, direction, props } = state;
  const aliases = signal(props.aliases);
  const changed = probe(`${id}:onChange`);
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <SnippetAliasesField
        testID={id}
        className={props.className}
        aliases={aliases()}
        onChange={(next) => {
          changed();
          aliases.set(next);
        }}
      />
    </View>
  );
}

export function SnippetAliasesFieldFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  addTranslations({ de: german });
  setLocale("de");
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {snippetAliasesFieldStates.map((state) => <StatefulField state={state} />)}
    </View>
  );
}
