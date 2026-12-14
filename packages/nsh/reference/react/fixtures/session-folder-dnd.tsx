import { DraggableSessionRow, DroppableFolderWrapper, SessionFolderDndScope, SessionFolderOwnersProvider } from "@/components/session/sidebar/folders/sessionFolderDnd";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { sessionFolderDndFrameId, sessionFolderDndItemId, sessionFolderDndStates } from "../../../src/ui/session-folder-dnd.states";
import { Tag } from "./tag";

function StateFrame({ state }: { state: (typeof sessionFolderDndStates)[number] }) {
  const { t } = useI18n();
  const contents = (
    <SessionFolderDndScope scopeKey={state.scopeKey} ownerKey={state.scopeOwner} hasFolders={state.hasFolders} onSessionDroppedOnFolder={() => undefined}>
      <div className="flex flex-col gap-1">
        {state.folders.map((folder) => (
          <DroppableFolderWrapper key={folder.id} folderId={folder.id} scopeKey={folder.scopeKey} ownerKey={folder.ownerKey} disabled={folder.disabled}>
            {(ref, isOver) => (
              <div ref={ref} data-testid={sessionFolderDndItemId(state.id, folder.id)} className={`flex h-8 items-center rounded-md px-2 ${isOver ? "bg-interactive-selection text-interactive-selection-foreground" : "bg-muted/30"}`}>
                <span className="text-[13.5px] leading-[20px]">{t("sessions.sidebar.folder.newFolderName")}</span>
              </div>
            )}
          </DroppableFolderWrapper>
        ))}
        {state.sessions.map((session) => (
          <Tag key={session.id} id={sessionFolderDndItemId(state.id, session.id)}>
            <DraggableSessionRow
              sessionId={session.id}
              dragKey={session.dragKey}
              ownerKey={session.ownerKey}
              sessionDirectory={state.scopeKey}
              sessionTitle={session.title}
              archivedBucket={session.archivedBucket}
            >
              <div className="flex h-8 items-center px-2">
                <span className="min-w-0 truncate text-[13.5px] leading-[20px]">{session.title}</span>
              </div>
            </DraggableSessionRow>
          </Tag>
        ))}
      </div>
    </SessionFolderDndScope>
  );
  return (
    <div data-testid={sessionFolderDndFrameId(state.id)} dir={state.direction} className="p-4" style={{ width: state.width }}>
      {state.ownerKeys === undefined ? contents : (
        <SessionFolderOwnersProvider ownerKeys={state.ownerKeys}>{contents}</SessionFolderOwnersProvider>
      )}
    </div>
  );
}

export function SessionFolderDndFixture() {
  return (
    <I18nProvider>
      <div className="flex w-max items-start gap-2 bg-background text-foreground antialiased">
        {[sessionFolderDndStates.slice(0, 3), sessionFolderDndStates.slice(3)].map((column) => (
          <div key={column[0]?.id} className="flex flex-col items-start gap-2">
            {column.map((state) => <StateFrame key={state.id} state={state} />)}
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
