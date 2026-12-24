import { View } from "nsh";

import { PermissionActions, PermissionCard } from "../../src/ui/permission-card";
import { permissionCardStatesOf, SHORTCUT_HINTS } from "../../src/ui/permission-card.states";
import type { PermissionCardFixtureKind, PermissionCardState } from "../../src/ui/permission-card.states";
import { probe } from "../probe";

function StateView(props: { state: PermissionCardState; kind: PermissionCardFixtureKind }) {
  const { state } = props;
  const { summary, isShellAction, visiblePatterns, filePreviews, canSave, savePatterns } = state.lifted;
  const actions = {
    canSave,
    savePatterns,
    offline: props.kind === "offline",
    shortcutHints: props.kind === "shortcuts" ? SHORTCUT_HINTS : undefined,
  };
  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
      {state.kind === "card" ? (
        <PermissionCard
          testID={state.id}
          permission={state.permission}
          onResponse={(reply, note) => probe(["response", state.id, reply, ...(note ? [note] : [])].join(":"))()}
          content={{ summary, isShellAction, visiblePatterns, filePreviews }}
          actions={actions}
        />
      ) : (
        <PermissionActions
          testID={state.id}
          permission={state.permission}
          variant={state.variant}
          isResponding={state.isResponding}
          onRespond={(reply) => probe(`respond:${state.id}:${reply}`)()}
          {...actions}
        />
      )}
    </View>
  );
}

function Fixture(props: { kind: PermissionCardFixtureKind }) {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {permissionCardStatesOf[props.kind].map((state) => <StateView state={state} kind={props.kind} />)}
    </View>
  );
}

export const PermissionCardFixture = () => <Fixture kind="default" />;
export const PermissionCardOfflineFixture = () => <Fixture kind="offline" />;
export const PermissionCardShortcutsFixture = () => <Fixture kind="shortcuts" />;
