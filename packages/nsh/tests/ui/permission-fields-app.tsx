import "../../src/host/install";

import { mount, signal, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { recordProbe } from "../../harness/probe";
import { ShortcutBridge } from "../../src/host/shortcut-bridge";
import { Button } from "../../src/ui/button";
import { CommentTextEditor } from "../../src/ui/comment-text-editor";
import { bindEditorKeys } from "../../src/ui/composer/editor-keys";
import { Input } from "../../src/ui/input/input";
import { KnowledgeComposer } from "../../src/ui/knowledge-composer";
import { PermissionDock } from "../../src/ui/permission-dock";
import { permissionDockStates } from "../../src/ui/permission-dock.states";

const { id: _id, width: _width, direction: _direction, ...state } = permissionDockStates[0]!;

mount(() => {
  const focused = signal(false), offline = signal(false), slow = signal(false), savable = signal(true);
  const comment = signal(""), message = signal("");
  const off = () => false;
  bindEditorKeys({
    focused, mobile: off, expanded: off, shell: off, choiceOffered: off, hostList: () => undefined, hostListOpen: off, ownListOpen: off, recallsUp: off, recallsDown: off,
    send: () => recordProbe("message:send"), newline: () => recordProbe("message:line"), continueLine: () => recordProbe("message:line"),
    recall: () => {}, keepInline: () => {}, leaveShell: () => {}, closeOwnList: () => {}, collapse: () => {}, onEscape: () => undefined,
  });
  const remap = (permission_allow_once: string) => useUIStore.setState({ shortcutOverrides: { permission_allow_once } });
  return (
    <View class="flex-1 bg-background">
      <ShortcutBridge />
      <View class="flex-row">
        <Button testID="offline" label="offline" onPress={() => offline.set(true)} />
        <Button testID="slow" label="slow" onPress={() => slow.set(true)} />
        <Button testID="unsavable" label="unsavable" onPress={() => savable.set(false)} />
        <Button testID="on-mod" label="on mod" onPress={() => remap("mod+enter")} />
        <Button testID="on-shift" label="on shift" onPress={() => remap("shift+enter")} />
        <Button testID="always-on-alt" label="always on alt" onPress={() => useUIStore.setState({ shortcutOverrides: { permission_allow_once: "mod+shift+9", permission_allow_always: "alt+enter" } })} />
      </View>
      <View style={{ width: 560, marginTop: 500 }}>
        <PermissionDock
          {...state} testID="card" isFromSubagent={() => false} shortcutHints={() => undefined} offline={offline()}
          permissions={savable() ? state.permissions : state.permissions.map((each) => ({ ...each, save: [] }))}
          respond={async (_permission, reply) => {
            recordProbe(`card:${reply}`);
            if (slow()) await new Promise(() => {});
          }}
        />
        <Input testID="message" accessibilityLabel="Message" value={message()} onChangeText={message.set} onFocus={() => focused.set(true)} onBlur={() => focused.set(false)} />
        <CommentTextEditor
          testID="comment" aria-label="Comment" value={comment()} onChange={comment.set} onSubmit={() => recordProbe("comment:send")} onCancel={() => {}} enterSubmits placeholder="Comment"
          imagePaste={{ pendingFilenames: new Set(), takePastedImages: () => null }}
        />
        <KnowledgeComposer
          testID="note" placeholder="Note" addLabel="Add" maxLength={400} projectPath="/fixture/permission-fields" draftKind="note"
          onSubmit={(text) => { recordProbe(`note:${text}`); return true; }}
        />
      </View>
    </View>
  );
});
