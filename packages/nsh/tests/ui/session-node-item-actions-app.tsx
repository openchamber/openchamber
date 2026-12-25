import "../../src/host/install";
import { installScreenProviders } from "../app/screen-providers";

import { cleanup, host, keymap, mount, signal, Text, View } from "nsh";

import { shiftKeyListeners } from "../../src/state/shift-key-held";
import { DroppableFolderWrapper, SessionFolderDndScope, SessionFolderOwnersProvider } from "../../src/ui/session-folder-dnd";
import { SessionNodeItem } from "../../src/ui/session-node-item";
import { fixtureRowProps, sessionNodeItemStates } from "../../src/ui/session-node-item.states";

const OWNER = "project-a";
const SCOPE = "/work";

function App() {
  const did = signal<string[]>([]);
  const say = (line: string) => did.set([...did(), line]);
  const menu = signal<string | null>(null);
  const row = fixtureRowProps(sessionNodeItemStates[0]);
  const inWork = signal(false);
  const node = signal(row.node);
  cleanup(keymap.bind("f9", () => node.set({ ...node(), session: { ...node().session } }), { when: "always" }));
  return (
    <View class="h-[600px] w-[340px] bg-sidebar text-foreground" {...shiftKeyListeners}>
      <SessionFolderOwnersProvider ownerKeys={[OWNER]}>
        <SessionFolderDndScope scopeKey={SCOPE} ownerKey={OWNER} hasFolders renderDragPreview={({ sessionTitle }) => <Text>{`dragging ${sessionTitle}`}</Text>}
          onSessionDroppedOnFolder={(id, target) => say(`drop ${id} on ${target.folderId}`)}>
          <SessionNodeItem {...row} liveNode={node()} testID="row" folderOwnerKey={OWNER} alwaysShowActions={host.params.touchActions === true}
            openSidebarMenuKey={menu()} setOpenSidebarMenuKey={menu.set}
            work={{ canTrackWork: true, pinBlocksWork: false, isInWork: inWork(), showDoneHint: false, toggleWork: () => { inWork.set(!inWork()); say("track"); } }}
            handleSessionSelect={(id) => say(`open ${id}`)} handleSessionDoubleClick={(id) => say(`rename ${id}`)}
            handleDeleteSession={(session, source) => say(`${source?.hardDelete ? "delete" : "archive"} ${session.id}`)}>{null}</SessionNodeItem>
          <View class="h-10" />
          <DroppableFolderWrapper folderId="folder" scopeKey={SCOPE} ownerKey={OWNER}>
            {(ref, over) => <View ref={ref} testID="folder" class="h-10"><Text>{over ? "over the folder" : "the folder"}</Text></View>}
          </DroppableFolderWrapper>
        </SessionFolderDndScope>
      </SessionFolderOwnersProvider>
      <View testID="outside" class="h-10" />
      <Text>{`did: ${did().join(", ")}`}</Text>
    </View>
  );
}

installScreenProviders("/work");
mount(App);
