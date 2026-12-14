import { signal, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { ChangesGroupHeader } from "../../src/ui/changes-group-header";
import { changesGroupHeaderStates } from "../../src/ui/changes-group-header.states";
import type { ChangesGroupHeaderState } from "../../src/ui/changes-group-header.states";
import { probe } from "../probe";

function HeaderFrame({ state }: { state: ChangesGroupHeaderState }) {
  const { id, width, contentWidth, direction, labels, props } = state;
  const staged = props.actionSymbol === "-";
  const collapsed = signal(props.collapsed);
  const toggle = probe(`${id}:onToggleCollapsed`);

  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <View style={{ width: contentWidth ?? width }}>
        <ChangesGroupHeader
          {...props}
          testID={id}
          treeViewportWidth={contentWidth === undefined ? undefined : width}
          title={labels?.title ?? t(staged ? "gitView.changes.stagedTitle" : "gitView.changes.title")}
          actionAllLabel={labels?.actionAllLabel ?? t(staged ? "gitView.changes.unstageAllAria" : "gitView.changes.stageAllAria")}
          collapsed={collapsed()}
          onActionAll={probe(`${id}:onActionAll`)}
          onToggleCollapsed={() => {
            toggle();
            collapsed.set(!collapsed());
          }}
        />
      </View>
    </View>
  );
}

export function ChangesGroupHeaderFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 pt-12 text-foreground antialiased">
      {changesGroupHeaderStates.map((state) => <HeaderFrame state={state} />)}
    </View>
  );
}
