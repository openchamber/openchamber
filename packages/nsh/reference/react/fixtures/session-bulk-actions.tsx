import * as React from "react";

import { SessionBulkActions } from "@/components/session/sidebar/folders/SessionBulkActions";
import { I18nProvider } from "@/lib/i18n";
import { useSessionMultiSelectStore } from "@/stores/useSessionMultiSelectStore";

import { SESSION_BULK_SELECTION, sessionBulkActionsStates } from "../../../src/ui/session-bulk-actions.states";

const noop = () => undefined;
const noScopes = () => [];
const noOwners = new Map<string, string>();

export function SessionBulkActionsFixture() {
  React.useState(() => {
    useSessionMultiSelectStore.setState({ enabled: true, selectedIds: new Set(SESSION_BULK_SELECTION), scopeKey: null });
    return null;
  });
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {sessionBulkActionsStates.map(({ id, width, direction }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <div data-testid={id}>
              <SessionBulkActions
                getFolderScopesForProject={noScopes}
                isInlineEditing={false}
                startFolderRename={noop}
                folderOwnerKeyBySessionId={noOwners}
              />
            </div>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
