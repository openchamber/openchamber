import { Text, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { DraggableSessionRow, DroppableFolderWrapper, SessionFolderDndScope, SessionFolderOwnersProvider } from "../../src/ui/session-folder-dnd";
import { sessionFolderDndFrameId, sessionFolderDndItemId, sessionFolderDndStates } from "../../src/ui/session-folder-dnd.states";
import { probe } from "../probe";

function SessionTitle({ title }: { title: string }) {
  return (
    <View class="h-8 justify-center px-2">
      <Text class="truncate text-[13.5px] leading-[20px]">{title}</Text>
    </View>
  );
}

function StateFrame({ state }: { state: (typeof sessionFolderDndStates)[number] }) {
  const contents = () => (
    <SessionFolderDndScope
      scopeKey={state.scopeKey}
      ownerKey={state.scopeOwner}
      hasFolders={state.hasFolders}
      renderDragPreview={({ sessionTitle }) => <SessionTitle title={sessionTitle} />}
      onSessionDroppedOnFolder={(sessionId, target, sourceOwnerKey) => probe(`drop:${JSON.stringify([sessionId, target, sourceOwnerKey])}`)()}
    >
      <View class="gap-1">
        {state.folders.map((folder) => (
          <DroppableFolderWrapper
            folderId={folder.id}
            scopeKey={folder.scopeKey}
            ownerKey={folder.ownerKey}
            disabled={folder.disabled}
            isArchivedFolderScope={folder.archivedScope}
          >
            {(ref, isOver) => (
              <View
                ref={ref}
                testID={sessionFolderDndItemId(state.id, folder.id)}
                class={`h-8 justify-center rounded-md px-2 ${isOver ? "bg-interactive-selection text-interactive-selection-foreground" : "bg-muted/30"}`}
              >
                <Text class="text-[13.5px] leading-[20px]">{t("sessions.sidebar.folder.newFolderName")}</Text>
              </View>
            )}
          </DroppableFolderWrapper>
        ))}
        {state.sessions.map((session) => {
          const id = sessionFolderDndItemId(state.id, session.id);
          return (
            <View onFocusIn={probe(`focus:${id}`)}>
              <DraggableSessionRow
                testID={id}
                sessionId={session.id}
                dragKey={session.dragKey}
                ownerKey={session.ownerKey}
                sessionDirectory={state.scopeKey}
                sessionTitle={session.title}
                archivedBucket={session.archivedBucket}
              >
                <SessionTitle title={session.title} />
              </DraggableSessionRow>
            </View>
          );
        })}
      </View>
    </SessionFolderDndScope>
  );
  return (
    <View testID={sessionFolderDndFrameId(state.id)} class="p-4" style={{ width: state.width, direction: state.direction }}>
      {state.ownerKeys === undefined ? contents() : (
        <SessionFolderOwnersProvider ownerKeys={state.ownerKeys}>{contents()}</SessionFolderOwnersProvider>
      )}
    </View>
  );
}

export function SessionFolderDndFixture() {
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-2 bg-background text-foreground antialiased">
      {[sessionFolderDndStates.slice(0, 3), sessionFolderDndStates.slice(3)].map((column) => (
        <View class="items-start gap-2">{column.map((state) => <StateFrame state={state} />)}</View>
      ))}
    </View>
  );
}
