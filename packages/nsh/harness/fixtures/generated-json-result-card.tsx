import { Clipboard, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { GeneratedJsonResultCard } from "../../src/ui/generated-json-result-card";
import { generatedJsonResultCardLocale, generatedJsonResultCardRows } from "../../src/ui/generated-json-result-card.states";
import { probe } from "../probe";

export function GeneratedJsonResultCardFixture() {
  void showLocale(generatedJsonResultCardLocale);

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-8 text-foreground">
      {locale() === generatedJsonResultCardLocale ? generatedJsonResultCardRows.map((row) => (
        <View class="flex-row items-start gap-3">
          {row.map(({ id, width, direction, props, clipboardFails }) => (
            <View testID={`${id}-frame`} style={{ width, direction }}>
              <View class="my-4">
                <GeneratedJsonResultCard
                  {...props}
                  testID={id}
                  copyTextToClipboard={async (text) => {
                    probe(`copy:${id}`)();
                    probe(`payload:${id}:${JSON.stringify(text)}`)();
                    return { ok: !clipboardFails && await Clipboard.writeText(text) !== "failed" };
                  }}
                />
              </View>
            </View>
          ))}
        </View>
      )) : null}
    </View>
  );
}
