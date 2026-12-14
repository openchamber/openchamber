import { host, mount, signal, Text, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { SettingsInfoHint } from "../../src/ui/settings-info-hint";
import { settingsInfoHintCases, settingsInfoHintControls } from "../../src/ui/settings-info-hint.states";
import { probe } from "../probe";

type HintCase = {
  id: string;
  labelKey: (typeof settingsInfoHintCases)[number]["labelKey"];
  contentKey: (typeof settingsInfoHintCases)[number]["contentKey"];
  triggerClass?: string;
  contentClass?: string;
  optional?: boolean;
};

function HintRow(props: { hint: HintCase; show: boolean }) {
  const hint = props.hint;
  return (
    <View testID={hint.id} class="flex-row items-center gap-2 text-[12.5px] leading-[18px] text-muted-foreground antialiased">
      <Text testID={`${hint.id}-label`}>{t(hint.labelKey)}</Text>
      {props.show ? (
        <SettingsInfoHint testID={hint.id} className={hint.triggerClass} contentClassName={hint.contentClass}>
          <Text testID={`${hint.id}-text`}>{t(hint.contentKey)}</Text>
        </SettingsInfoHint>
      ) : null}
    </View>
  );
}

export function SettingsInfoHintFixture() {
  const showOptional = signal(true);
  const [defaultHint, ...otherHints]: readonly HintCase[] = settingsInfoHintCases;
  const outsidePress = probe("outside");

  return (
    <View testID="fixture" class="self-start items-start w-[520px] gap-12 px-[112px] pt-[72px] pb-[96px] bg-background">
      <HintRow hint={defaultHint} show />
      {host.params.outsideNonFocusable === "true" ? (
        <View class="h-6 justify-center px-2" testID={settingsInfoHintControls.outside} focusable={false} onPress={outsidePress}>
          <Text>{t("gitView.common.done")}</Text>
        </View>
      ) : (
        <Button variant="ghost" size="xs" testID={settingsInfoHintControls.outside} onPress={outsidePress}>
          <Text>{t("gitView.common.done")}</Text>
        </Button>
      )}
      {otherHints.map((hint) => <HintRow hint={hint} show={!hint.optional || showOptional()} />)}
      <Button
        variant="chip"
        size="xs"
        testID={settingsInfoHintControls.toggle}
        pressed={showOptional()}
        onPress={() => showOptional.set(!showOptional())}
      >
        <Text>{t("chat.permissionCard.showDetails")}</Text>
      </Button>
    </View>
  );
}

if (host.params.standalone === "true") mount(SettingsInfoHintFixture);
