import { host, platform, signal, Text, View } from "nsh";
import { addTranslations, setLocale } from "nsh/i18n";

import { t } from "../../src/lib/i18n";
import french from "../../src/lib/i18n/catalogs/fr.json";
import { Button } from "../../src/ui/button";
import { GitDrillHeader } from "../../src/ui/git-drill-header";
import { gitDrillHeaderStates } from "../../src/ui/git-drill-header.states";
import type { GitDrillHeaderState } from "../../src/ui/git-drill-header.states";
import { Icon } from "../../src/ui/icon";
import { probe } from "../probe";

function HeaderFrame({ state }: { state: GitDrillHeaderState }) {
  const { id, width, direction, title, meta, focusOnMount, action } = state;
  const focusRequested = signal(focusOnMount);
  const wentBack = signal(false);
  const refreshing = signal(action === "disabled");
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <GitDrillHeader
        testID={id}
        backLabel={t("commitComparison.backToList")}
        title={wentBack() ? t("gitView.history.commitsPlaceholder") : title}
        meta={meta.map((part, index) => (
          <Text
            testID={`${id}-meta-${index}`}
            class={index === 0 ? "min-w-0 shrink truncate" : "shrink-0"}
          >
            {part}
          </Text>
        ))}
        actions={action ? (
          <Button
            testID={`${id}-action`}
            size="sm"
            variant="ghost"
            class="size-7 p-0 text-muted-foreground hover:text-foreground"
            disabled={refreshing()}
            accessibilityLabel={t("session.githubIssuePicker.actions.refresh")}
            onPress={() => {
              probe(`${id}:refresh`)();
              refreshing.set(true);
            }}
          >
            <Icon name="refresh" class="size-4" />
          </Button>
        ) : null}
        focusOnMount={focusRequested()}
        onFocused={() => {
          probe(`${id}:onFocused`)();
          focusRequested.set(false);
        }}
        onBack={() => {
          probe(`${id}:onBack`)();
          wentBack.set(true);
        }}
      />
    </View>
  );
}

export function GitDrillHeaderFixture() {
  addTranslations({
    fr: {
      "commitComparison.backToList": french["commitComparison.backToList"],
      "gitView.history.commitsPlaceholder": french["gitView.history.commitsPlaceholder"],
      "session.githubIssuePicker.actions.refresh": french["session.githubIssuePicker.actions.refresh"],
    },
  });
  setLocale("fr");
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {gitDrillHeaderStates.map((state) => <HeaderFrame state={state} />)}
    </View>
  );
}
