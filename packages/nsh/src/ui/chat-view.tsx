import { cleanup, signal } from "nsh";

import { getChatsRoot, subscribeChatsRoot } from "@/lib/chatDirectories";
import { normalizePath } from "@/lib/pathNormalization";
import { useSpaceArchivesStore } from "@/lib/spaces/space-archives";
import { resolveGlobalSessionDirectory } from "@/stores/globalSessionStructure";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { isSessionDirectoryAdmitted, resolveAdmittedLineageDirectory } from "@/sync/session-admission-rule";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { memo, select, track } from "../state/bind";
import { ChatContainer } from "./chat-container";
import { ChatErrorBoundary } from "./chat-error-boundary";

type PinnedSession = { sessionId: string; directory: string | null };

export type ChatViewProps = {
  active?: boolean;
  readOnly?: boolean;
  pinnedSession?: PinnedSession;
  registerParentSessionBack?: (handler: (() => void) | null) => void;
};

function admittedPin(pinned: PinnedSession): PinnedSession | null {
  const { projects } = track(useProjectsStore);
  const { availableWorktreesByProject } = track(useSessionUIStore);
  const { entityById } = track(useGlobalSessionsStore);
  track(useSpaceArchivesStore);
  const isAdmitted = (candidate: string | null) => isSessionDirectoryAdmitted(candidate, projects, availableWorktreesByProject);
  const record = entityById.get(pinned.sessionId);
  const recorded = record ? resolveGlobalSessionDirectory(record) : null;
  const current = !recorded || normalizePath(recorded) === normalizePath(pinned.directory) ? pinned.directory : recorded;
  const directory = isAdmitted(current) ? current : resolveAdmittedLineageDirectory(pinned.sessionId, entityById, isAdmitted);
  return directory ? { sessionId: pinned.sessionId, directory } : null;
}

const sameSelection = (a: PinnedSession | null, b: PinnedSession | null) =>
  a?.sessionId === b?.sessionId && a?.directory === b?.directory;

function SelectedChat(props: ChatViewProps) {
  const chatsRoot = signal(getChatsRoot());
  cleanup(subscribeChatsRoot(() => chatsRoot.set(getChatsRoot())));
  const selection = memo(() => {
    const pinned = props.pinnedSession;
    if (pinned) {
      chatsRoot();
      return admittedPin(pinned);
    }
    const { currentSessionId, currentSessionDirectory } = track(useSessionUIStore);
    return currentSessionId ? { sessionId: currentSessionId, directory: currentSessionDirectory } : null;
  }, sameSelection);

  return (
    <ChatContainer
      active={props.active ?? true}
      readOnly={props.readOnly ?? false}
      pinnedSession={props.pinnedSession}
      currentSelection={selection()}
      registerParentSessionBack={props.registerParentSessionBack}
    />
  );
}

export function ChatView(props: ChatViewProps) {
  const storedSessionId = select(useSessionUIStore, (state) => state.currentSessionId);
  const sessionId = memo(() => props.pinnedSession ? props.pinnedSession.sessionId : storedSessionId() ?? undefined);

  return (
    <ChatErrorBoundary sessionId={sessionId()}>
      <SelectedChat {...props} />
    </ChatErrorBoundary>
  );
}
