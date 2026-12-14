import { useLayoutEffect, useMemo, useState } from "react";

import { DraftFolderTarget } from "@/components/chat/composer/ui/DraftFolderTarget";
import { Button } from "@/components/ui/button";
import { formatMessage, I18nProvider, useI18n } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { dict as spanish } from "@/lib/i18n/messages/es";
import { I18nContext } from "@/lib/i18n/react-context";
import type { I18nContextValue } from "@/lib/i18n/react-context";
import { useSessionFoldersStore } from "@/stores/useSessionFoldersStore";
import { useSessionUIStore, type NewSessionDraftState } from "@/sync/session-ui-store";

import { draftFolderActions, draftFolderTargetStates, initialFolderName, renamedFolderName, type DraftFolderTargetState } from "../../../src/ui/draft-folder-target.states";
import { Tagger } from "./tag";

const scope = "/repo";
const folders = (name?: string | null) => ({
  [scope]: name == null ? [] : [{ id: "folder", name, sessionIds: [], createdAt: 1 }],
});

function Targets({ state }: { state: DraftFolderTargetState }) {
  const [ready, setReady] = useState(false);
  const parentI18n = useI18n();
  const rtl = state.direction === "rtl";
  const i18n = useMemo<I18nContextValue>(() => ({
    ...parentI18n,
    locale: rtl ? "ar" : "es",
    direction: state.direction,
    t: (key, params) => formatMessage(rtl ? arabic : spanish, key, params),
  }), [parentI18n, rtl, state.direction]);

  useLayoutEffect(() => {
    const { newSessionDraft } = useSessionUIStore.getState();
    const { foldersMap } = useSessionFoldersStore.getState();
    const draft: NewSessionDraftState = {
      draftId: 1,
      open: state.props.open === true,
      target: "project",
      directoryOverride: state.destination === "different-directory" ? "/other" : scope,
      parentID: null,
      targetFolderId: state.destination === "missing-folder" ? "missing" : state.props.folderName !== undefined || state.destination ? "folder" : undefined,
      pendingWorktreeRequestId: state.destination === "requested-worktree" ? "pending" : undefined,
    };
    useSessionUIStore.setState({ newSessionDraft: draft });
    useSessionFoldersStore.setState({ foldersMap: folders(state.destination ? initialFolderName : state.props.folderName) });
    setReady(true);
    return () => {
      useSessionUIStore.setState({ newSessionDraft });
      useSessionFoldersStore.setState({ foldersMap });
    };
  }, [state]);
  const tag = (root: HTMLElement) => {
    const target = root.querySelector(`[data-testid="${state.id}-frame"] > span`);
    target?.setAttribute("data-testid", state.id);
    target?.querySelector(":scope > svg")?.setAttribute("data-testid", `${state.id}-icon`);
    target?.querySelector(":scope > span")?.setAttribute("data-testid", `${state.id}-text`);
  };
  const actions = [
    () => useSessionFoldersStore.setState({ foldersMap: folders(renamedFolderName) }),
    () => useSessionUIStore.setState(({ newSessionDraft }) => ({
      newSessionDraft: { ...newSessionDraft, directoryOverride: newSessionDraft.directoryOverride === scope ? "/other" : scope },
    })),
    () => useSessionFoldersStore.setState({ foldersMap: folders() }),
  ];
  return (
    <I18nContext.Provider value={i18n}>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ display: "flex", width: state.width }}>
          {ready ? <DraftFolderTarget /> : null}
        </div>
        {ready && state.id === draftFolderTargetStates[0].id ? (
          <div style={{ display: "flex", gap: 8 }}>
            {draftFolderActions.map(({ id, labelKey }, index) => (
              <Button key={id} data-testid={id} variant="ghost" size="sm" onClick={actions[index]}>
                {i18n.t(labelKey, { folderName: initialFolderName })}
              </Button>
            ))}
          </div>
        ) : null}
      </div>
    </I18nContext.Provider>
  );
}

function Fixture({ state }: { state: DraftFolderTargetState }) {
  return <I18nProvider><Targets state={state} /></I18nProvider>;
}

export function DraftFolderTargetFixture() {
  return <Fixture state={draftFolderTargetStates[0]} />;
}

export const draftFolderTargetFixtures = draftFolderTargetStates.map((state) => [state.id, () => <Fixture state={state} />] as const);
