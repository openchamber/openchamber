import { host, platform, signal, Text, View } from "nsh";

import { currentIntlLocale, locale, showLocale, t } from "../../src/lib/i18n";
import { dateToLocaleString } from "../../src/lib/i18n/intl";
import { Icon } from "../../src/ui/icon";
import { OpencodeToolOutput } from "../../src/ui/opencode-tool-output";
import { opencodeToolOutputStates } from "../../src/ui/opencode-tool-output.states";
import type { OpencodeToolOutputState } from "../../src/ui/opencode-tool-output.states";
import { probe } from "../probe";

const ACTION = "h-6 self-start flex-row items-center gap-1.5 whitespace-nowrap text-[12.5px] leading-[18px] text-muted-foreground hover:text-foreground focus-visible:text-foreground";

function OutputFrame({ id, width, direction, result, raw, output, end }: OpencodeToolOutputState) {
  const showingRaw = signal(false);
  const label = () => t(showingRaw() ? "chat.toolPart.openchamber.raw.hide" : "chat.toolPart.openchamber.raw.show");
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <OpencodeToolOutput
        testID={id}
        result={result}
        formattedDateTimes={end ? { end: dateToLocaleString(new Date(end), currentIntlLocale(), { dateStyle: "medium", timeStyle: "short" }) } : undefined}
        rawToggle={raw ? (
          <View class="items-start">
            <View testID={`${id}-raw`} class={ACTION} role="button" accessibilityLabel={label()} onPress={() => {
              probe(`${id}:${showingRaw() ? "hide" : "show"}:${output}`)();
              showingRaw.set(!showingRaw());
            }}>
              <Icon name="code-box" class="size-3.5" />
              <Text>{label()}</Text>
            </View>
            {showingRaw() ? <Text testID={`${id}-answer`} class="text-[12.5px] leading-[18px]">{output}</Text> : null}
          </View>
        ) : null}
      />
    </View>
  );
}

export function OpencodeToolOutputFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      <View testID="opencode-tool-output-language" role="button" class={ACTION}
        accessibilityLabel={t("common.language.ukrainian")} onPress={() => void showLocale("uk")}>
        <Text>{t("common.language.ukrainian")}</Text>
      </View>
      {locale() === "uk" ? <View testID="opencode-tool-output-translated" /> : null}
      {opencodeToolOutputStates.map((state) => <OutputFrame {...state} />)}
    </View>
  );
}
