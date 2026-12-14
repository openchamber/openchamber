import { host, platform, signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { CommitDrillHeader } from "../../src/ui/commit-drill-header";
import { commitDrillHeaderActions, commitDrillHeaderLocale, commitDrillHeaderStates } from "../../src/ui/commit-drill-header.states";
import { probe } from "../probe";

function HeaderFrame({ state }: { state: typeof commitDrillHeaderStates[number] }) {
  const { id, width, direction, props } = state;
  const focusOnMount = signal(props.focusOnMount);
  const actions = commitDrillHeaderActions(state, <></>, (name, entry) => {
    probe(`${id}:${name}:${JSON.stringify(entry)}`)();
  });
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <CommitDrillHeader
        {...props}
        testID={id}
        actions={actions}
        focusOnMount={focusOnMount()}
        onFocused={() => {
          probe(`${id}:focused`)();
          focusOnMount.set(false);
        }}
        onBack={probe(`${id}:back`)}
        onCopyHash={(hash) => probe(`${id}:copy:${hash}`)()}
      />
    </View>
  );
}

export function CommitDrillHeaderFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(commitDrillHeaderLocale);
  return () => locale() === commitDrillHeaderLocale ? (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {commitDrillHeaderStates.map((state) => <HeaderFrame state={state} />)}
    </View>
  ) : null;
}
