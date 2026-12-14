import { t } from "../../../lib/i18n";

// packages/ui's components/session/useSessionAiRenameAction reads the session's
// completed turns from the JavaScript message caches (sync/sync-context) and
// saves the title through sync/session-actions, the per-event sync layer NSH
// runs in Rust (shared-modules.json "hot"). openchamber-native has no API that
// returns the turns of a session that is not open, so the action stays off and
// says why.
export function useSessionAiRenameAction(_sessionID: string, _directory: string | null | undefined, _open: boolean) {
  return {
    pending: false,
    disabled: true,
    hint: t("sessions.aiRename.unavailableNative"),
    run: () => undefined,
  };
}
