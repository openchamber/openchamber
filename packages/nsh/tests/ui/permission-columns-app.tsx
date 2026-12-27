import "../../src/host/install";

import { mount, View } from "nsh";

import { recordProbe } from "../../harness/probe";
import { ShortcutBridge } from "../../src/host/shortcut-bridge";
import { Input } from "../../src/ui/input/input";
import { PermissionDock } from "../../src/ui/permission-dock";
import { permissionDockStates } from "../../src/ui/permission-dock.states";
import { sideChatFocused } from "../../src/ui/permission-keys";

const { id: _id, width: _width, direction: _direction, ...state } = permissionDockStates[0]!;
const dock = (name: string, aside: boolean) => (
  <PermissionDock
    {...state} testID={name} aside={aside} isFromSubagent={() => false} shortcutHints={() => undefined}
    respond={async (_permission, reply) => recordProbe(`${name}:${reply}`)}
  />
);

mount(() => (
  <View class="flex-1 bg-background">
    <ShortcutBridge />
    <View class="flex-row items-start gap-4 p-4" style={{ paddingTop: 400 }}>
      <View style={{ width: 560 }}>{dock("main", false)}</View>
      <View style={{ width: 560 }} onFocusIn={() => sideChatFocused.set(true)} onFocusOut={() => sideChatFocused.set(false)}>
        {dock("side", true)}
        <Input testID="side-field" accessibilityLabel="Side field" />
      </View>
    </View>
  </View>
));
