import { host, platform, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { ArchivedWorktreeRow } from "../../src/ui/archived-worktree-row";
import { archiveFixtureLocale, archivedWorktreeRowStates } from "../../src/ui/archived-worktree-row.states";
import { probe } from "../probe";

export function ArchivedWorktreeRowFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(archiveFixtureLocale);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 pt-12 text-foreground antialiased">
      {locale() === archiveFixtureLocale ? archivedWorktreeRowStates.map(({ id, width, direction, archive, busy, touch, nativeLabels }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <ArchivedWorktreeRow
            testID={id}
            archive={archive}
            busy={busy}
            touch={touch}
            {...nativeLabels}
            onRestore={probe(`${id}:onRestore`)}
            onDelete={probe(`${id}:onDelete`)}
          />
        </View>
      )) : null}
    </View>
  );
}
