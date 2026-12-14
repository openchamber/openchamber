import { host, signal, View } from "nsh";

import type { SharedTrustChoice } from "@/lib/sharedTrustConfirmation";

import { showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { MobileOverlayPanel } from "../../src/ui/mobile-overlay-panel/mobile-overlay-panel";
import { SharedTrustConfirmDialog } from "../../src/ui/shared-trust-confirm-dialog";
import { REQUEST_CONFIRMATION, SHARED_TRUST_OPEN, WORKTREE_TITLE, sharedTrustConfirmDialogStates, sharedTrustState } from "../../src/ui/shared-trust-confirm-dialog.states";
import { probe } from "../probe";

export function SharedTrustConfirmDialogFixture() {
  const state = sharedTrustState(String(host.params.state ?? host.params.unit));
  const ready = signal(state.locale === "en");
  if (!ready()) void showLocale(state.locale).then((ok) => ready.set(ok));
  const request = signal(state.behindWorktreeSheet ? null : state.request);
  const worktree = signal(Boolean(state.behindWorktreeSheet));
  const worktreeClosed = probe("worktree:close");
  const settle = (choice: SharedTrustChoice) => {
    probe(`shared-trust:${choice}`)();
    request.set(null);
  };

  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={{ width: state.width, height: state.height, direction: state.direction }}>
      {worktree() ? (
        <MobileOverlayPanel
          open
          title={WORKTREE_TITLE}
          onClose={() => {
            worktreeClosed();
            worktree.set(false);
          }}
          scrollContent={false}
        >
          <Button testID={SHARED_TRUST_OPEN} label={REQUEST_CONFIRMATION} onPress={() => request.set(state.request)} />
        </MobileOverlayPanel>
      ) : null}
      {ready() ? (
        <SharedTrustConfirmDialog testID={state.id} request={request()} settleSharedTrustConfirmation={settle} />
      ) : null}
    </View>
  );
}

export const sharedTrustConfirmDialogFixtures = sharedTrustConfirmDialogStates.map(
  ({ id }) => [id, SharedTrustConfirmDialogFixture] as const,
);
