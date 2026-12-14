import { host, platform, Text, View } from "nsh";

import { t } from "../../src/lib/i18n";
import ar from "../../src/lib/i18n/catalogs/ar.json";
import de from "../../src/lib/i18n/catalogs/de.json";
import { KnowledgeSplit } from "../../src/ui/knowledge-split";
import { knowledgeSplitStates } from "../../src/ui/knowledge-split.states";
import { probe } from "../probe";

export function KnowledgeSplitFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {knowledgeSplitStates.map(({ id, width, height, direction, locale, props }) => (
        <View testID={`${id}-frame`} style={{ width, height, direction }}>
          <KnowledgeSplit
            testID={id}
            list={props.list.map((title, index) => (
              <View testID={`${id}-row-${index}`} class="h-6 shrink-0 justify-center">
                <Text class="self-start text-[13.5px] leading-[20px]">{title}</Text>
              </View>
            ))}
            detail={props.detail === null ? null : (
              <View testID={`${id}-entry`} class="h-6 shrink-0 justify-center">
                <Text class="self-start text-[13.5px] leading-[20px]">{props.detail}</Text>
              </View>
            )}
            emptyLabel={locale === "en" ? t(props.emptyLabel) : (locale === "ar" ? ar : de)[props.emptyLabel]}
          />
        </View>
      ))}
    </View>
  );
}
