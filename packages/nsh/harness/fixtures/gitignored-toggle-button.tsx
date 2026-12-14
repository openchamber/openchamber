import { host, platform, signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { GitignoredToggleButton } from "../../src/ui/gitignored-toggle-button";
import { gitignoredToggleButtonState } from "../../src/ui/gitignored-toggle-button.states";
import { probe } from "../probe";

export function GitignoredToggleButtonFixture() {
  const { id, width, direction, locale: language, props } = gitignoredToggleButtonState(String(host.params.state ?? host.params.unit ?? ""));
  const showGitignored = signal(props.showGitignored);
  const recordChange = probe(`${id}:change`);
  const disabled = host.params.disabled === "true";
  const uncontrolled = host.params.uncontrolled === "true";

  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  if (locale() !== language) void showLocale(language);

  return (
    <View testID="fixture" class="self-start items-start bg-background px-24 pt-4 pb-16 text-foreground">
      {locale() === language ? (
        <View testID={`${id}-frame`} disabled={disabled} style={{ width, direction }} class="items-start">
          <GitignoredToggleButton
            {...props}
            testID={id}
            showGitignored={uncontrolled ? undefined : showGitignored()}
            onShowGitignoredChange={(next) => {
              recordChange();
              showGitignored.set(next);
            }}
          />
        </View>
      ) : null}
    </View>
  );
}
